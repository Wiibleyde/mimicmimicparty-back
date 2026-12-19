import { prisma } from "../../infra/prisma";
import { friendService } from "../friends/service";
import { type PersonalPackService, personalPackService } from "./personal-service";
import { newShareCode } from "./share-code";
import { createPrismaPackShareRepository, type PackShareRepository } from "./share-repository";
import type { DrawPack, PackResult, SharedPack } from "./types";

type PersonalDrawPack = Pick<DrawPack, "id" | "visibility"> & { ownerId: string };

export type PackShareService = ReturnType<typeof createPackShareService>;

const notFound = { ok: false, code: "PACK_NOT_FOUND" } as const;

export function createPackShareService({
  repository,
  packs,
  friendIds,
  areFriends,
  blockedIds,
  newCode = newShareCode,
}: {
  repository: PackShareRepository;
  packs: Pick<PersonalPackService, "owned">;
  friendIds: (userId: string) => Promise<string[]>;
  areFriends: (userId: string, otherId: string) => Promise<boolean>;
  blockedIds: (userId: string) => Promise<string[]>;
  newCode?: () => string;
}) {
  return {
    async createCode(ownerId: string, id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      if (!(await packs.owned(ownerId, id))) return notFound;
      const pack = await repository.setShareCode(id, newCode());
      return pack ? { ok: true, pack } : notFound;
    },

    async revokeCode(ownerId: string, id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      if (!(await packs.owned(ownerId, id))) return notFound;
      const pack = await repository.revokeShareCode(id);
      return pack ? { ok: true, pack } : notFound;
    },

    async join(
      userId: string,
      shareCode: string,
    ): Promise<{ ok: true; pack: SharedPack } | typeof notFound> {
      const pack = await repository.joinByCode(shareCode, userId);
      return pack ? { ok: true, pack } : notFound;
    },

    leave(userId: string, packId: string): Promise<boolean> {
      return repository.removeMember(packId, userId);
    },

    async listShared(userId: string): Promise<SharedPack[]> {
      const [friends, blocked] = await Promise.all([friendIds(userId), blockedIds(userId)]);
      const packs = await repository.listShared(userId, friends);
      return packs.filter((pack) => !blocked.includes(pack.owner.id));
    },

    blockedIds,

    async canPlay(
      { id, ownerId, visibility }: PersonalDrawPack,
      userId: string | null,
      blocked: readonly string[],
    ): Promise<boolean> {
      if (!userId) return false;
      if (ownerId === userId) return true;
      if (blocked.includes(ownerId)) return false;
      if (visibility === "FRIENDS" && (await areFriends(ownerId, userId))) return true;
      return repository.isMember(id, userId);
    },
  };
}

export const packShareService = createPackShareService({
  repository: createPrismaPackShareRepository(prisma),
  packs: personalPackService,
  friendIds: (userId) => friendService.friendIds(userId),
  areFriends: (userId, otherId) => friendService.areFriends(userId, otherId),
  blockedIds: (userId) => friendService.blockedEitherWay(userId),
});
