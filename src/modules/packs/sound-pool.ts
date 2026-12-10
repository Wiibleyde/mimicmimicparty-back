import type { SoundPool } from "../../game/runtime/room";
import { prisma } from "../../infra/prisma";
import { soundService } from "../sounds/service";
import { createPrismaPackRepository, type PackRepository } from "./repository";

type SoundPoolDeps = {
  packs: Pick<PackRepository, "findForDraw">;
  sounds: { activeSoundIds(): Promise<string[]> };
};

export function createSoundPool({ packs, sounds }: SoundPoolDeps) {
  return {
    async resolve(packIds?: readonly string[]): Promise<SoundPool> {
      if (!packIds) return { ok: true, soundIds: await sounds.activeSoundIds() };
      const found = await packs.findForDraw(packIds);
      if (found.length < packIds.length || found.some((pack) => !pack.published)) {
        return { ok: false, code: "PACK_UNAVAILABLE" };
      }
      // TODO(SCRUM-279): accepter un pack SHOP acheté par l'hôte.
      if (found.some((pack) => pack.accessType === "SHOP")) {
        return { ok: false, code: "PACK_LOCKED" };
      }
      return { ok: true, soundIds: [...new Set(found.flatMap((pack) => pack.activeSoundIds))] };
    },
  };
}

export const soundPool = createSoundPool({
  packs: createPrismaPackRepository(prisma),
  sounds: soundService,
});
