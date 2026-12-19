import type { PrismaClient } from "../../generated/prisma/client";
import type { SoundSummary } from "./repository";

export type OwnedSound = Pick<SoundSummary, "id" | "name" | "durationMs" | "createdAt">;

type StorageKeys = Pick<SoundSummary, "originalKey" | "playbackKey">;

export interface OwnedSoundRepository {
  listOwned(ownerId: string): Promise<OwnedSound[]>;
  countOwned(ownerId: string): Promise<number>;
  deleteOwned(ownerId: string, id: string): Promise<StorageKeys | "REPORTED" | null>;
}

export function createPrismaOwnedSoundRepository(prisma: PrismaClient): OwnedSoundRepository {
  return {
    listOwned(ownerId) {
      return prisma.sound.findMany({
        where: { ownerId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, name: true, durationMs: true, createdAt: true },
      });
    },
    countOwned(ownerId) {
      return prisma.sound.count({ where: { ownerId } });
    },
    deleteOwned(ownerId, id) {
      return prisma.$transaction(async (tx) => {
        // Le verrou fait attendre un signalement concurrent (clé étrangère) : il est vu ici, ou arrive après la suppression.
        const [keys] = await tx.$queryRaw<StorageKeys[]>`
          SELECT "originalKey", "playbackKey" FROM "Sound"
          WHERE id = ${id}::uuid AND "ownerId" = ${ownerId}::uuid FOR UPDATE`;
        if (!keys) return null;
        const pending = await tx.report.count({
          where: { soundId: id, resolution: null },
          take: 1,
        });
        if (pending > 0) return "REPORTED";
        await tx.sound.delete({ where: { id } });
        return keys;
      });
    },
  };
}
