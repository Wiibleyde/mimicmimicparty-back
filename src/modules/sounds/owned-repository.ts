import type { PrismaClient } from "../../generated/prisma/client";
import type { SoundSummary } from "./repository";

export type OwnedSound = Pick<SoundSummary, "id" | "name" | "durationMs" | "createdAt">;

type StorageKeys = Pick<SoundSummary, "originalKey" | "playbackKey">;

export interface OwnedSoundRepository {
  listOwned(ownerId: string): Promise<OwnedSound[]>;
  countOwned(ownerId: string): Promise<number>;
  deleteOwned(ownerId: string, id: string): Promise<StorageKeys | null>;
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
    async deleteOwned(ownerId, id) {
      const keys = await prisma.sound.findFirst({
        where: { id, ownerId },
        select: { originalKey: true, playbackKey: true },
      });
      if (!keys) return null;
      const { count } = await prisma.sound.deleteMany({ where: { id, ownerId } });
      return count > 0 ? keys : null;
    },
  };
}
