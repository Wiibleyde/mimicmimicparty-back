import type { SoundFeatures } from "../../game/scoring/features";
import { paginate } from "../../lib/pagination";
import {
  type SoundFilters,
  type SoundRepository,
  type SoundSummary,
  validReferences,
} from "./repository";

const matches = (sound: SoundSummary, { packId, category, active }: SoundFilters) =>
  (packId === undefined || sound.packs.some((pack) => pack.id === packId)) &&
  (category === undefined || sound.category === category) &&
  (active === undefined || sound.active === active);

export function createMemorySoundRepository(): SoundRepository & {
  features(id: string): SoundFeatures | undefined;
  setPacks(id: string, packs: SoundSummary["packs"]): void;
} {
  type StoredSound = SoundSummary & { features: SoundFeatures; fileHash: string };
  const sounds = new Map<string, StoredSound>();
  const summary = ({ features, fileHash, ...sound }: StoredSound): SoundSummary => sound;
  return {
    async create(sound) {
      const now = new Date();
      const created = { ...sound, active: true, packs: [], createdAt: now, updatedAt: now };
      sounds.set(sound.id, created);
      return summary(created);
    },
    async list(filters, query) {
      const matching = [...sounds.values()].reverse().filter((sound) => matches(sound, filters));
      return paginate(matching.map(summary), query);
    },
    async listCategories() {
      const categories = [...sounds.values()].flatMap(({ category }) => category ?? []);
      return [...new Set(categories)].sort();
    },
    async findById(id) {
      const sound = sounds.get(id);
      return sound ? summary(sound) : null;
    },
    async updateFeatures(id, data) {
      const sound = sounds.get(id);
      if (!sound) return null;
      const updated = { ...sound, ...data, updatedAt: new Date() };
      sounds.set(id, updated);
      return summary(updated);
    },
    async listActiveIds() {
      return [...sounds.values()].filter((sound) => sound.active).map((sound) => sound.id);
    },
    async findFeatures(ids) {
      return validReferences(ids.flatMap((id) => sounds.get(id) ?? []));
    },
    async findNames(ids) {
      return new Map(ids.flatMap((id) => sounds.get(id) ?? []).map(({ id, name }) => [id, name]));
    },
    async findByName(name) {
      const found = [...sounds.values()].find(
        (sound) => sound.name.toLowerCase() === name.toLowerCase(),
      );
      return found ? summary(found) : null;
    },
    async hasFileHash(fileHash) {
      return [...sounds.values()].some((sound) => sound.fileHash === fileHash);
    },
    async update(id, patch) {
      const sound = sounds.get(id);
      if (!sound) return null;
      const updated = { ...sound, ...patch, updatedAt: new Date() };
      sounds.set(id, updated);
      return summary(updated);
    },
    setPacks(id, packs) {
      const sound = sounds.get(id);
      if (sound) sounds.set(id, { ...sound, packs });
    },
    features(id) {
      return sounds.get(id)?.features;
    },
  };
}
