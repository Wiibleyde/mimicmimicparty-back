import { prisma } from "../../infra/prisma";
import { logger } from "../../lib/logger";
import { type AccountRepository, createPrismaAccountRepository } from "./repository";
import { hashSessionToken, newSessionToken } from "./session-token";
import type {
  Account,
  Authentication,
  Credentials,
  LoginResult,
  RegisterResult,
  Registration,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * DAY_MS;
const SESSION_RENEW_BELOW_MS = 15 * DAY_MS;
const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;

type PasswordHasher = {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
};

const bunPasswords: PasswordHasher = {
  hash: (password) => Bun.password.hash(password),
  verify: (password, hash) => Bun.password.verify(password, hash),
};

export function isBanned({ bannedAt, bannedUntil }: Account, now: Date): boolean {
  return bannedAt !== null && (bannedUntil === null || bannedUntil > now);
}

export type AccountService = ReturnType<typeof createAccountService>;

export function createAccountService({
  repository,
  passwords = bunPasswords,
  now = () => new Date(),
}: {
  repository: AccountRepository;
  passwords?: PasswordHasher;
  now?: () => Date;
}) {
  let dummyHash: Promise<string> | undefined;
  // Vérifie un mot de passe même pour un e-mail inconnu : le temps de réponse ne dit pas si le compte existe.
  function hashToCompare(hash: string | undefined): Promise<string> {
    if (hash) return Promise.resolve(hash);
    dummyHash ??= passwords.hash(crypto.randomUUID());
    return dummyHash;
  }

  async function openSession(userId: string): Promise<string> {
    const token = newSessionToken();
    const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
    await repository.createSession({ tokenHash: hashSessionToken(token), userId, expiresAt });
    return token;
  }

  async function takenField(email: string, pseudo: string) {
    if (await repository.findByEmail(email)) return "EMAIL_TAKEN" as const;
    if (await repository.findByPseudo(pseudo)) return "PSEUDO_TAKEN" as const;
    return undefined;
  }

  return {
    async register({ email, password, pseudo }: Registration): Promise<RegisterResult> {
      const taken = await takenField(email, pseudo);
      if (taken) return { ok: false, code: taken };
      const passwordHash = await passwords.hash(password);
      const created = await repository.create({ email, pseudo, passwordHash });
      if (created === "CONFLICT") {
        return { ok: false, code: (await takenField(email, pseudo)) ?? "EMAIL_TAKEN" };
      }
      return { ok: true, account: created, token: await openSession(created.id) };
    },

    async login({ email, password }: Credentials): Promise<LoginResult> {
      const found = await repository.findByEmail(email);
      const valid = await passwords.verify(password, await hashToCompare(found?.passwordHash));
      if (!found || !valid) return { ok: false, code: "INVALID_CREDENTIALS" };
      const { passwordHash, ...account } = found;
      if (isBanned(account, now())) {
        return { ok: false, code: "ACCOUNT_BANNED", until: account.bannedUntil };
      }
      return { ok: true, account, token: await openSession(account.id) };
    },

    async logout(token: string) {
      await repository.deleteSession(hashSessionToken(token));
    },

    async authenticate(token: string): Promise<Authentication | null> {
      const tokenHash = hashSessionToken(token);
      const session = await repository.findSession(tokenHash);
      if (!session) return null;
      const current = now().getTime();
      if (session.expiresAt.getTime() <= current) {
        await repository.deleteSession(tokenHash);
        return null;
      }
      if (isBanned(session.account, now())) return null;
      const renewed = session.expiresAt.getTime() - current < SESSION_RENEW_BELOW_MS;
      if (renewed) await repository.extendSession(tokenHash, new Date(current + SESSION_TTL_MS));
      return { account: session.account, renewed };
    },

    deleteExpiredSessions() {
      return repository.deleteExpiredSessions(now());
    },
  };
}

export const accountRepository = createPrismaAccountRepository(prisma);
export const accountService = createAccountService({ repository: accountRepository });

export function scheduleSessionCleanup(service: AccountService = accountService) {
  const timer = setInterval(() => {
    service
      .deleteExpiredSessions()
      .then((count) => {
        if (count > 0) logger.info({ count }, "Expired sessions deleted");
      })
      .catch((err) => logger.error({ err }, "Session cleanup failed"));
  }, SESSION_CLEANUP_INTERVAL_MS);
  timer.unref();
}
