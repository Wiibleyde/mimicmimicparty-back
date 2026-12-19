import type { PackRefusal, SoundPool } from "../../game/runtime/room";
import { prisma } from "../../infra/prisma";
import { soundService } from "../sounds/service";
import { createPrismaPackRepository, type PackRepository } from "./repository";
import { type PackShareService, packShareService } from "./share-service";
import { type PackShopService, packShopService } from "./shop-service";
import type { DrawPack } from "./types";

type SoundPoolDeps = {
  packs: Pick<PackRepository, "findForDraw">;
  sounds: { activeSoundIds(): Promise<string[]> };
  shares: Pick<PackShareService, "canPlay" | "blockedIds">;
  shop: Pick<PackShopService, "owns">;
};

export function createSoundPool({ packs, sounds, shares, shop }: SoundPoolDeps) {
  async function refusal(
    pack: DrawPack,
    userId: string | null,
    blocked: readonly string[],
  ): Promise<PackRefusal | null> {
    const { ownerId } = pack;
    if (ownerId) {
      return (await shares.canPlay({ ...pack, ownerId }, userId, blocked))
        ? null
        : "PACK_UNAVAILABLE";
    }
    if (!pack.published) return "PACK_UNAVAILABLE";
    if (pack.accessType === "FREE") return null;
    return userId && (await shop.owns(pack.id, userId)) ? null : "PACK_LOCKED";
  }

  return {
    async resolve(
      packIds: readonly string[] | undefined,
      userId: string | null,
    ): Promise<SoundPool> {
      if (!packIds) return { ok: true, soundIds: await sounds.activeSoundIds() };
      const found = await packs.findForDraw(packIds);
      if (found.length < packIds.length) return { ok: false, code: "PACK_UNAVAILABLE" };
      const blocked =
        userId && found.some((pack) => pack.ownerId) ? await shares.blockedIds(userId) : [];
      const refusals = await Promise.all(found.map((pack) => refusal(pack, userId, blocked)));
      const code = refusals.includes("PACK_UNAVAILABLE")
        ? "PACK_UNAVAILABLE"
        : refusals.find(Boolean);
      if (code) return { ok: false, code };
      return { ok: true, soundIds: [...new Set(found.flatMap((pack) => pack.activeSoundIds))] };
    },
  };
}

export const soundPool = createSoundPool({
  packs: createPrismaPackRepository(prisma),
  sounds: soundService,
  shares: packShareService,
  shop: packShopService,
});
