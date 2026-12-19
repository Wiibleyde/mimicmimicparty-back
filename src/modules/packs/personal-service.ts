import { prisma } from "../../infra/prisma";
import { limits } from "../../lib/limits";
import { createPrismaPackRepository, type PackRepository } from "./repository";
import type { Pack, PackResult, PersonalPackPatch } from "./types";

export type PersonalPackService = ReturnType<typeof createPersonalPackService>;

const notFound = { ok: false, code: "PACK_NOT_FOUND" } as const;
const nameTaken = { ok: false, code: "PACK_NAME_TAKEN" } as const;

export function createPersonalPackService({ repository }: { repository: PackRepository }) {
  async function owned(ownerId: string, id: string): Promise<Pack | null> {
    const pack = await repository.findById(id);
    return pack?.ownerId === ownerId ? pack : null;
  }

  return {
    owned,

    list(ownerId: string): Promise<Pack[]> {
      return repository.list({ ownerId });
    },

    async get(ownerId: string, id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      const pack = await owned(ownerId, id);
      return pack ? { ok: true, pack } : notFound;
    },

    async create(
      ownerId: string,
      name: string,
    ): Promise<PackResult<"PACK_NAME_TAKEN" | "TOO_MANY_PACKS">> {
      if ((await repository.countOwned(ownerId)) >= limits.personalPacksMax) {
        return { ok: false, code: "TOO_MANY_PACKS" };
      }
      const pack = await repository.create({ name, accessType: "FREE", ownerId });
      return pack === "CONFLICT" ? nameTaken : { ok: true, pack };
    },

    async update(
      ownerId: string,
      id: string,
      patch: PersonalPackPatch,
    ): Promise<PackResult<"PACK_NOT_FOUND" | "PACK_NAME_TAKEN">> {
      if (!(await owned(ownerId, id))) return notFound;
      const pack = await repository.update(id, patch);
      if (pack === "CONFLICT") return nameTaken;
      return pack ? { ok: true, pack } : notFound;
    },

    async setSounds(
      ownerId: string,
      id: string,
      soundIds: string[],
    ): Promise<PackResult<"PACK_NOT_FOUND" | "UNKNOWN_SOUNDS">> {
      if (!(await owned(ownerId, id))) return notFound;
      const existing = await repository.existingSoundIds(soundIds, ownerId);
      if (soundIds.some((soundId) => !existing.has(soundId))) {
        return { ok: false, code: "UNKNOWN_SOUNDS" };
      }
      const pack = await repository.setSounds(id, soundIds);
      if (pack === "UNKNOWN_SOUNDS") return { ok: false, code: "UNKNOWN_SOUNDS" };
      return pack ? { ok: true, pack } : notFound;
    },

    async remove(ownerId: string, id: string): Promise<boolean> {
      return (await owned(ownerId, id)) !== null && repository.delete(id);
    },
  };
}

export const personalPackService = createPersonalPackService({
  repository: createPrismaPackRepository(prisma),
});
