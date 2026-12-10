import { type AccountRepository, pseudoKey } from "./repository";
import type { Account } from "./types";

type StoredAccount = Account & { passwordHash: string };

export function createMemoryAccountRepository(): AccountRepository & {
  save(account: Partial<StoredAccount> & Pick<Account, "id">): void;
  sessionCount(): number;
} {
  const accounts = new Map<string, StoredAccount>();
  const sessions = new Map<string, { userId: string; expiresAt: Date }>();
  const strip = ({ passwordHash, ...account }: StoredAccount): Account => ({ ...account });
  const taken = (field: "email" | "pseudo", value: string, exceptId?: string) =>
    [...accounts.values()].some((account) =>
      field === "email"
        ? account.email === value && account.id !== exceptId
        : pseudoKey(account.pseudo) === pseudoKey(value) && account.id !== exceptId,
    );

  return {
    async create(account) {
      if (taken("email", account.email) || taken("pseudo", account.pseudo)) return "CONFLICT";
      const stored: StoredAccount = {
        ...account,
        id: crypto.randomUUID(),
        avatarKey: null,
        role: "PLAYER",
        bannedAt: null,
        bannedUntil: null,
      };
      accounts.set(stored.id, stored);
      return strip(stored);
    },
    async findById(id) {
      const account = accounts.get(id);
      return account ? strip(account) : null;
    },
    async findByEmail(email) {
      return [...accounts.values()].find((account) => account.email === email) ?? null;
    },
    async findByPseudo(pseudo) {
      const account = [...accounts.values()].find(
        (candidate) => pseudoKey(candidate.pseudo) === pseudoKey(pseudo),
      );
      return account ? strip(account) : null;
    },
    async findByIds(ids) {
      return ids.flatMap((id) => {
        const account = accounts.get(id);
        return account ? [strip(account)] : [];
      });
    },
    async update(id, patch) {
      const account = accounts.get(id);
      if (!account) throw new Error(`Unknown account ${id}`);
      if (patch.pseudo !== undefined && taken("pseudo", patch.pseudo, id)) return "CONFLICT";
      const updated = {
        ...account,
        ...(patch.pseudo !== undefined && { pseudo: patch.pseudo }),
        ...(patch.avatarKey !== undefined && { avatarKey: patch.avatarKey }),
      };
      accounts.set(id, updated);
      return strip(updated);
    },
    async setRole(email, role) {
      const account = [...accounts.values()].find((candidate) => candidate.email === email);
      if (!account) return null;
      account.role = role;
      return strip(account);
    },
    async createSession({ tokenHash, userId, expiresAt }) {
      sessions.set(tokenHash, { userId, expiresAt });
    },
    async findSession(tokenHash) {
      const session = sessions.get(tokenHash);
      const account = session && accounts.get(session.userId);
      return session && account ? { expiresAt: session.expiresAt, account: strip(account) } : null;
    },
    async extendSession(tokenHash, expiresAt) {
      const session = sessions.get(tokenHash);
      if (session) session.expiresAt = expiresAt;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async deleteExpiredSessions(now) {
      let count = 0;
      for (const [hash, session] of sessions) {
        if (session.expiresAt <= now) {
          sessions.delete(hash);
          count++;
        }
      }
      return count;
    },
    save(account) {
      const existing = accounts.get(account.id);
      const base: StoredAccount = existing ?? {
        id: account.id,
        email: `${account.id}@example.test`,
        pseudo: account.id.slice(0, 8),
        passwordHash: "",
        avatarKey: null,
        role: "PLAYER",
        bannedAt: null,
        bannedUntil: null,
      };
      accounts.set(account.id, { ...base, ...account });
    },
    sessionCount() {
      return sessions.size;
    },
  };
}
