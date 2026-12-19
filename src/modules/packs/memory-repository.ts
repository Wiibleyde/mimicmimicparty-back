import type { PackRepository } from "./repository";
import type { PackShareRepository } from "./share-repository";
import type { PackShopRepository } from "./shop-repository";
import type { Pack, SharedPack, ShopPack } from "./types";

type MemorySound = { active: boolean; ownerId?: string | null };
type StoredPack = Omit<Pack, "activeSoundCount" | "previewSoundId">;

export function createMemoryPackRepository(
  sounds: Map<string, MemorySound>,
  pseudoOf: (userId: string) => string = (userId) => userId,
): PackRepository & PackShareRepository & PackShopRepository {
  const packs = new Map<string, StoredPack>();
  const members = new Set<string>();
  const owned = new Set<string>();
  const memberKey = (packId: string, userId: string) => `${packId}:${userId}`;
  const view = (pack: StoredPack): Pack => {
    const active = pack.soundIds.filter((id) => sounds.get(id)?.active);
    return {
      ...pack,
      soundIds: [...pack.soundIds],
      activeSoundCount: active.length,
      previewSoundId: active[0] ?? null,
    };
  };
  const shared = (pack: StoredPack): SharedPack => {
    const { id, name, activeSoundCount, previewSoundId } = view(pack);
    const ownerId = pack.ownerId ?? "";
    return {
      id,
      name,
      activeSoundCount,
      previewSoundId,
      owner: { id: ownerId, pseudo: pseudoOf(ownerId) },
    };
  };
  const shopPack = (pack: StoredPack, userId: string | null): ShopPack => {
    const { id, name, activeSoundCount, previewSoundId, coverKey } = view(pack);
    return {
      id,
      name,
      activeSoundCount,
      previewSoundId,
      coverKey,
      owned: userId !== null && owned.has(memberKey(id, userId)),
    };
  };
  const shopPacks = (userId: string | null) =>
    [...packs.values()]
      .filter((p) => p.ownerId === null && p.accessType === "SHOP" && p.published)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => shopPack(p, userId));
  const nameTaken = (name: string, ownerId: string | null, exceptId?: string) =>
    [...packs.values()].some((p) => p.name === name && p.ownerId === ownerId && p.id !== exceptId);
  const patchPack = (id: string, patch: Partial<StoredPack>) => {
    const pack = packs.get(id);
    if (!pack) return null;
    Object.assign(pack, patch, { updatedAt: new Date() });
    return view(pack);
  };

  return {
    async list({ ownerId }) {
      return [...packs.values()]
        .filter((p) => p.ownerId === ownerId)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(view);
    },
    async listPublished() {
      return (await this.list({ ownerId: null })).filter((p) => p.published);
    },
    async findById(id) {
      const pack = packs.get(id);
      return pack ? view(pack) : null;
    },
    async create(input) {
      if (nameTaken(input.name, input.ownerId)) return "CONFLICT";
      const at = new Date();
      const pack: StoredPack = {
        ...input,
        id: crypto.randomUUID(),
        published: false,
        visibility: "PRIVATE",
        shareCode: null,
        soundIds: [],
        coverKey: null,
        createdAt: at,
        updatedAt: at,
      };
      packs.set(pack.id, pack);
      return view(pack);
    },
    async update(id, patch) {
      const pack = packs.get(id);
      if (pack && patch.name !== undefined && nameTaken(patch.name, pack.ownerId, id)) {
        return "CONFLICT";
      }
      return patchPack(id, patch);
    },
    async setSounds(id, soundIds) {
      return patchPack(id, { soundIds: [...soundIds] });
    },
    async setCover(id, coverKey) {
      return patchPack(id, { coverKey });
    },
    async delete(id) {
      return packs.delete(id);
    },
    async countOwned(ownerId) {
      return [...packs.values()].filter((p) => p.ownerId === ownerId).length;
    },
    async existingSoundIds(ids, ownerId) {
      return new Set(
        ids.filter((id) => {
          const sound = sounds.get(id);
          return sound && [null, undefined, ownerId].includes(sound.ownerId);
        }),
      );
    },
    async countActive(ids) {
      return ids.filter((id) => sounds.get(id)?.active).length;
    },
    async findForDraw(ids) {
      return ids.flatMap((id) => {
        const pack = packs.get(id);
        if (!pack) return [];
        const { published, accessType, ownerId, visibility } = pack;
        const activeSoundIds = pack.soundIds.filter((soundId) => sounds.get(soundId)?.active);
        return [{ id, published, accessType, ownerId, visibility, activeSoundIds }];
      });
    },
    async setShareCode(id, shareCode) {
      return patchPack(id, { shareCode });
    },
    async revokeShareCode(id) {
      for (const key of members) if (key.startsWith(`${id}:`)) members.delete(key);
      return patchPack(id, { shareCode: null });
    },
    async joinByCode(shareCode, userId) {
      const pack = [...packs.values()].find((p) => p.shareCode === shareCode);
      if (!pack) return null;
      if (pack.ownerId !== userId) members.add(memberKey(pack.id, userId));
      return shared(pack);
    },
    async removeMember(packId, userId) {
      return members.delete(memberKey(packId, userId));
    },
    async isMember(packId, userId) {
      return members.has(memberKey(packId, userId));
    },
    async listShared(userId, friendIds) {
      return [...packs.values()]
        .filter(
          (p) =>
            p.ownerId !== null &&
            p.ownerId !== userId &&
            (members.has(memberKey(p.id, userId)) ||
              (p.visibility === "FRIENDS" && friendIds.includes(p.ownerId))),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(shared);
    },
    async listShop(userId) {
      return shopPacks(userId);
    },
    async listOwned(userId) {
      return shopPacks(userId).filter((p) => p.owned);
    },
    async obtain(packId, userId) {
      if (!shopPacks(userId).some((p) => p.id === packId)) return null;
      owned.add(memberKey(packId, userId));
      return shopPacks(userId).find((p) => p.id === packId) ?? null;
    },
    async owns(packId, userId) {
      return owned.has(memberKey(packId, userId));
    },
  };
}
