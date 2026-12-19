import type { SoundFeatures } from "../../game/scoring/features";
import { type AudioProcessor, ffmpegAudio } from "../../infra/audio";
import { withTempFile } from "../../infra/ffmpeg";
import { prisma } from "../../infra/prisma";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import type { Page, PageQuery } from "../../lib/pagination";
import { analyzeSound } from "./analysis";
import { fingerprint } from "./fingerprint";
import { regenerateFeatures } from "./regenerate-features";
import {
  createPrismaSoundRepository,
  type SoundFilters,
  type SoundPatch,
  type SoundRepository,
  type SoundSummary,
} from "./repository";
import type {
  AddOwnedSoundResult,
  AddSoundResult,
  NewSoundInput,
  OwnedSoundInput,
  RegenerateFeaturesResult,
  SoundView,
  UpdateSoundResult,
} from "./types";

export type SoundService = ReturnType<typeof createSoundService>;

export const playbackPath = (id: string) => `/sounds/${id}/playback.mp3`;
export const optionalPlaybackPath = (id: string | null) => id && playbackPath(id);
const playbackKey = (id: string) => `sounds/${id}/playback.mp3`;

export function createSoundService({
  repository,
  storage,
  audio,
  newId = () => crypto.randomUUID(),
}: {
  repository: SoundRepository;
  storage: Storage;
  audio: AudioProcessor;
  newId?: () => string;
}) {
  const toView = ({ originalKey, playbackKey, ...sound }: SoundSummary): SoundView => ({
    ...sound,
    playbackUrl: playbackPath(sound.id),
  });

  async function store(
    input: NewSoundInput,
    ownerId: string | null,
    fileHash: string,
    path: string,
  ): Promise<AddOwnedSoundResult> {
    const analysis = await analyzeSound(audio, path);
    if (!analysis.ok) return analysis;
    const { format, features, playback } = analysis;

    const id = newId();
    const originalKey = `sounds/${id}/original.${format.extension}`;
    let sound: SoundSummary;
    try {
      await storage.upload(originalKey, input.file, format.type);
      await storage.upload(playbackKey(id), playback, "audio/mpeg");
      sound = await repository.create({
        id,
        name: input.name,
        aliases: input.aliases,
        category: input.category,
        originalKey,
        playbackKey: playbackKey(id),
        fileHash,
        durationMs: features.durationMs,
        features,
        featuresVersion: features.version,
        ownerId,
      });
    } catch (err) {
      await Promise.allSettled([storage.delete(originalKey), storage.delete(playbackKey(id))]);
      throw err;
    }
    return { ok: true, sound: toView(sound) };
  }

  async function add(input: NewSoundInput, ownerId: string | null): Promise<AddOwnedSoundResult> {
    if (input.file.size > limits.soundMaxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
    const fileHash = await fingerprint(input.file);
    return withTempFile(input.file, (path) => store(input, ownerId, fileHash, path));
  }

  return {
    async add(input: NewSoundInput): Promise<AddSoundResult> {
      if (await repository.findByName(input.name)) return { ok: false, code: "NAME_TAKEN" };
      return add(input, null);
    },

    addOwned(ownerId: string, { file, name }: OwnedSoundInput): Promise<AddOwnedSoundResult> {
      return add({ file, name, aliases: [], category: null }, ownerId);
    },

    async list(filters: SoundFilters, query: PageQuery): Promise<Page<SoundView>> {
      const { items, total } = await repository.list(filters, query);
      return { items: items.map(toView), total };
    },

    categories(): Promise<string[]> {
      return repository.listCategories();
    },

    async regenerateFeatures(id: string): Promise<RegenerateFeaturesResult> {
      const result = await regenerateFeatures({ repository, storage, audio }, id);
      return result.ok ? { ok: true, sound: toView(result.sound) } : result;
    },

    async update(id: string, patch: SoundPatch): Promise<UpdateSoundResult> {
      if (patch.name !== undefined) {
        const homonym = await repository.findByName(patch.name);
        if (homonym && homonym.id !== id) return { ok: false, code: "NAME_TAKEN" };
      }
      const sound = await repository.update(id, patch);
      if (!sound) return { ok: false, code: "SOUND_NOT_FOUND" };
      return { ok: true, sound: toView(sound) };
    },

    hasFileHash(fileHash: string): Promise<boolean> {
      return repository.hasFileHash(fileHash);
    },

    activeSoundIds(): Promise<string[]> {
      return repository.listActiveIds();
    },

    referenceFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>> {
      return repository.findFeatures(ids);
    },

    soundNames(ids: readonly string[]): Promise<Map<string, string>> {
      return repository.findNames(ids);
    },

    ownerId(id: string): Promise<string | null | undefined> {
      return repository.findOwnerId(id);
    },

    playback(id: string): Promise<StoredFile | null> {
      return storage.read(playbackKey(id));
    },
  };
}

export const soundService = createSoundService({
  repository: createPrismaSoundRepository(prisma),
  storage,
  audio: ffmpegAudio,
});
