import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import type { Account, Role } from "./types";

type NewAccount = { email: string; pseudo: string; passwordHash: string };
type NewSession = { tokenHash: string; userId: string; expiresAt: Date };
type StoredSession = { expiresAt: Date; account: Account };
export type ProfilePatch = { pseudo?: string; avatarKey?: string | null };

export interface AccountRepository {
  create(account: NewAccount): Promise<Account | "CONFLICT">;
  findById(id: string): Promise<Account | null>;
  findByEmail(email: string): Promise<(Account & { passwordHash: string }) | null>;
  findByPseudo(pseudo: string): Promise<Account | null>;
  findByIds(ids: readonly string[]): Promise<Account[]>;
  update(id: string, patch: ProfilePatch): Promise<Account | "CONFLICT">;
  setRole(email: string, role: Role): Promise<Account | null>;
  createSession(session: NewSession): Promise<void>;
  findSession(tokenHash: string): Promise<StoredSession | null>;
  extendSession(tokenHash: string, expiresAt: Date): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<number>;
}

export const pseudoKey = (pseudo: string) => pseudo.normalize("NFKC").toLowerCase();

const accountFields = {
  id: true,
  email: true,
  pseudo: true,
  avatarKey: true,
  role: true,
  bannedAt: true,
  bannedUntil: true,
} as const;

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

async function orConflict(write: () => Promise<Account>): Promise<Account | "CONFLICT"> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) return "CONFLICT";
    throw err;
  }
}

export function createPrismaAccountRepository(prisma: PrismaClient): AccountRepository {
  return {
    create(account) {
      return orConflict(() =>
        prisma.user.create({
          data: { ...account, pseudoKey: pseudoKey(account.pseudo) },
          select: accountFields,
        }),
      );
    },
    findById(id) {
      return prisma.user.findUnique({ where: { id }, select: accountFields });
    },
    findByEmail(email) {
      return prisma.user.findUnique({
        where: { email },
        select: { ...accountFields, passwordHash: true },
      });
    },
    findByPseudo(pseudo) {
      return prisma.user.findUnique({
        where: { pseudoKey: pseudoKey(pseudo) },
        select: accountFields,
      });
    },
    findByIds(ids) {
      return prisma.user.findMany({ where: { id: { in: [...ids] } }, select: accountFields });
    },
    update(id, { pseudo, avatarKey }) {
      return orConflict(() =>
        prisma.user.update({
          where: { id },
          data: {
            ...(pseudo !== undefined && { pseudo, pseudoKey: pseudoKey(pseudo) }),
            ...(avatarKey !== undefined && { avatarKey }),
          },
          select: accountFields,
        }),
      );
    },
    async setRole(email, role) {
      const { count } = await prisma.user.updateMany({ where: { email }, data: { role } });
      return count === 0
        ? null
        : prisma.user.findUnique({ where: { email }, select: accountFields });
    },
    async createSession(session) {
      await prisma.session.create({ data: session });
    },
    async findSession(tokenHash) {
      const session = await prisma.session.findUnique({
        where: { tokenHash },
        select: { expiresAt: true, user: { select: accountFields } },
      });
      return session && { expiresAt: session.expiresAt, account: session.user };
    },
    async extendSession(tokenHash, expiresAt) {
      await prisma.session.updateMany({ where: { tokenHash }, data: { expiresAt } });
    },
    async deleteSession(tokenHash) {
      await prisma.session.deleteMany({ where: { tokenHash } });
    },
    async deleteExpiredSessions(now) {
      const { count } = await prisma.session.deleteMany({ where: { expiresAt: { lte: now } } });
      return count;
    },
  };
}
