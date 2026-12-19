import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { packInclude, toPack } from "./repository";
import type { Pack, SharedPack } from "./types";

export interface PackShareRepository {
  setShareCode(id: string, shareCode: string): Promise<Pack | null>;
  revokeShareCode(id: string): Promise<Pack | null>;
  joinByCode(shareCode: string, userId: string): Promise<SharedPack | null>;
  removeMember(packId: string, userId: string): Promise<boolean>;
  isMember(packId: string, userId: string): Promise<boolean>;
  listShared(userId: string, friendIds: readonly string[]): Promise<SharedPack[]>;
}

const sharedInclude = { ...packInclude, owner: { select: { id: true, pseudo: true } } } as const;

type StoredSharedPack = Prisma.PackGetPayload<{ include: typeof sharedInclude }>;

function toShared({ owner, ...stored }: StoredSharedPack): SharedPack {
  const { id, name, activeSoundCount, previewSoundId } = toPack(stored);
  if (!owner) throw new Error(`Pack ${id} has no owner`);
  return { id, name, activeSoundCount, previewSoundId, owner };
}

export function createPrismaPackShareRepository(prisma: PrismaClient): PackShareRepository {
  const find = async (id: string) => {
    const pack = await prisma.pack.findUnique({ where: { id }, include: packInclude });
    return pack && toPack(pack);
  };
  return {
    async setShareCode(id, shareCode) {
      const { count } = await prisma.pack.updateMany({ where: { id }, data: { shareCode } });
      return count === 0 ? null : find(id);
    },
    async revokeShareCode(id) {
      const [{ count }] = await prisma.$transaction([
        prisma.pack.updateMany({ where: { id }, data: { shareCode: null } }),
        prisma.packMember.deleteMany({ where: { packId: id } }),
      ]);
      return count === 0 ? null : find(id);
    },
    joinByCode(shareCode, userId) {
      return prisma.$transaction(async (tx) => {
        // Verrou partagé : une révocation concurrente attend cet ajout puis l'efface, ou l'ajout attend la révocation et ne trouve plus le code.
        const [locked] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Pack" WHERE "shareCode" = ${shareCode} FOR SHARE`;
        if (!locked) return null;
        const pack = await tx.pack.findUniqueOrThrow({
          where: { id: locked.id },
          include: sharedInclude,
        });
        if (pack.ownerId !== userId) {
          await tx.packMember.createMany({
            data: [{ packId: pack.id, userId }],
            skipDuplicates: true,
          });
        }
        return toShared(pack);
      });
    },
    async removeMember(packId, userId) {
      const { count } = await prisma.packMember.deleteMany({ where: { packId, userId } });
      return count > 0;
    },
    async isMember(packId, userId) {
      return (await prisma.packMember.count({ where: { packId, userId }, take: 1 })) > 0;
    },
    async listShared(userId, friendIds) {
      const packs = await prisma.pack.findMany({
        where: {
          ownerId: { not: userId },
          OR: [
            { members: { some: { userId } } },
            { visibility: "FRIENDS", ownerId: { in: [...friendIds] } },
          ],
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        include: sharedInclude,
      });
      return packs.map(toShared);
    },
  };
}
