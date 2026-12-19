import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { type Page, type PageQuery, skipTake } from "../../lib/pagination";
import type { NewSanction, Sanction, UserRecord, UserSummary } from "./types";

export interface ModerationRepository {
  searchUsers(query: string | undefined, page: PageQuery): Promise<Page<UserSummary>>;
  findUser(id: string): Promise<UserRecord | null>;
  listSanctions(userId: string): Promise<Sanction[]>;
  /** Enregistre la sanction et l'état courant du compte ; un ban supprime aussi ses sessions. Une sanction en cours plus longue est gardée. */
  applySanction(sanction: NewSanction, now: Date): Promise<Sanction>;
  liftRestrictions(userId: string): Promise<boolean>;
  mutedUntil(userId: string): Promise<Date | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const summaryFields = {
  id: true,
  email: true,
  pseudo: true,
  role: true,
  createdAt: true,
  bannedAt: true,
  bannedUntil: true,
  mutedUntil: true,
} as const;

function searchWhere(query: string | undefined) {
  if (!query) return {};
  const contains = { contains: query, mode: "insensitive" } as const;
  return {
    OR: [{ pseudo: contains }, { email: contains }, ...(UUID.test(query) ? [{ id: query }] : [])],
  };
}

/** Le `where` écarte une sanction en cours qui finit plus tard : la plus longue reste. */
function restriction(
  { userId, type, expiresAt }: NewSanction,
  now: Date,
): Prisma.UserUpdateManyArgs | undefined {
  const before = { lt: expiresAt ?? undefined };
  if (type === "BAN") {
    const shorter = expiresAt ? { OR: [{ bannedAt: null }, { bannedUntil: before }] } : {};
    return {
      where: { id: userId, ...shorter },
      data: { bannedAt: now, bannedUntil: expiresAt },
    };
  }
  if (type === "MUTE") {
    return {
      where: { id: userId, OR: [{ mutedUntil: null }, { mutedUntil: before }] },
      data: { mutedUntil: expiresAt },
    };
  }
  return undefined;
}

export function createPrismaModerationRepository(prisma: PrismaClient): ModerationRepository {
  return {
    async searchUsers(query, page) {
      const where = searchWhere(query);
      const [items, total] = await prisma.$transaction([
        prisma.user.findMany({
          where,
          select: summaryFields,
          orderBy: { createdAt: "desc" },
          ...skipTake(page),
        }),
        prisma.user.count({ where }),
      ]);
      return { items, total };
    },
    async findUser(id) {
      const user = await prisma.user.findUnique({
        where: { id },
        select: { ...summaryFields, _count: { select: { reportsReceived: true } } },
      });
      if (!user) return null;
      const { _count, ...summary } = user;
      return { ...summary, reportsReceived: _count.reportsReceived };
    },
    listSanctions(userId) {
      return prisma.sanction.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
    },
    async applySanction(sanction, now) {
      const state = restriction(sanction, now);
      const [created] = await prisma.$transaction([
        prisma.sanction.create({ data: sanction }),
        ...(state ? [prisma.user.updateMany(state)] : []),
        ...(sanction.type === "BAN"
          ? [prisma.session.deleteMany({ where: { userId: sanction.userId } })]
          : []),
      ]);
      return created;
    },
    async liftRestrictions(userId) {
      const { count } = await prisma.user.updateMany({
        where: { id: userId },
        data: { bannedAt: null, bannedUntil: null, mutedUntil: null },
      });
      return count > 0;
    },
    async mutedUntil(userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { mutedUntil: true },
      });
      return user?.mutedUntil ?? null;
    },
  };
}
