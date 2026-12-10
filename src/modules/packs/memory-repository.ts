import type { PackRepository } from "./repository";
import type { Pack } from "./types";

export function createMemoryPackRepository(
  sounds: Map<string, { active: boolean }>,
): PackRepository {
  const packs = new Map<string, Omit<Pack, "activeSoundCount" | "previewSoundId">>();
  const view = (pack: Omit<Pack, "activeSoundCount" | "previewSoundId">): Pack => {
    const active = pack.soundIds.filter((id) => sounds.get(id)?.active);
    return {
      ...pack,
      soundIds: [...pack.soundIds],
      activeSoundCount: active.length,
      previewSoundId: active[0] ?? null,
    };
  };
  const nameTaken = (name: string, exceptId?: string) =>
    [...packs.values()].some((p) => p.name === name && p.id !== exceptId);

  return {
    async list(filter) {
      return [...packs.values()]
        .filter((p) => !filter || p.published === filter.published)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(view);
    },
    async findById(id) {
      const pack = packs.get(id);
      return pack ? view(pack) : null;
    },
    async create(input) {
      if (nameTaken(input.name)) return "CONFLICT";
      const at = new Date();
      const pack = {
        ...input,
        id: crypto.randomUUID(),
        published: false,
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
      if (!pack) return null;
      if (patch.name !== undefined && nameTaken(patch.name, id)) return "CONFLICT";
      Object.assign(pack, patch, { updatedAt: new Date() });
      return view(pack);
    },
    async setSounds(id, soundIds) {
      const pack = packs.get(id);
      if (!pack) return null;
      pack.soundIds = [...soundIds];
      return view(pack);
    },
    async setCover(id, coverKey) {
      const pack = packs.get(id);
      if (!pack) return null;
      Object.assign(pack, { coverKey, updatedAt: new Date() });
      return view(pack);
    },
    async delete(id) {
      return packs.delete(id);
    },
    async existingSoundIds(ids) {
      return new Set(ids.filter((id) => sounds.has(id)));
    },
    async countActive(ids) {
      return ids.filter((id) => sounds.get(id)?.active).length;
    },
    async findForDraw(ids) {
      return ids.flatMap((id) => {
        const pack = packs.get(id);
        if (!pack) return [];
        const { published, accessType } = pack;
        const activeSoundIds = pack.soundIds.filter((soundId) => sounds.get(soundId)?.active);
        return [{ id, published, accessType, activeSoundIds }];
      });
    },
  };
}
