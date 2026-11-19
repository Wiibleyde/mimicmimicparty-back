import type { SoundFeatures } from "../../game/scoring/features";
import { type SoundRepository, type SoundSummary, validReferences } from "./repository";

export function createMemorySoundRepository(): SoundRepository & {
  features(id: string): SoundFeatures | undefined;
} {
  const sounds = new Map<string, SoundSummary & { features: SoundFeatures }>();
  const summary = ({ features, ...sound }: SoundSummary & { features: SoundFeatures }) => sound;
  return {
    async create(sound) {
      const now = new Date();
      const created = { ...sound, active: true, createdAt: now, updatedAt: now };
      sounds.set(sound.id, created);
      return summary(created);
    },
    async list() {
      return [...sounds.values()].reverse().map(summary);
    },
    async listActiveIds() {
      return [...sounds.values()].filter((sound) => sound.active).map((sound) => sound.id);
    },
    async findFeatures(ids) {
      return validReferences(ids.flatMap((id) => sounds.get(id) ?? []));
    },
    async findByName(name) {
      const found = [...sounds.values()].find(
        (sound) => sound.name.toLowerCase() === name.toLowerCase(),
      );
      return found ? summary(found) : null;
    },
    async update(id, patch) {
      const sound = sounds.get(id);
      if (!sound) return null;
      const updated = { ...sound, ...patch, updatedAt: new Date() };
      sounds.set(id, updated);
      return summary(updated);
    },
    features(id) {
      return sounds.get(id)?.features;
    },
  };
}
