import {
  extractFeatures,
  FEATURES_SAMPLE_RATE,
  type SoundFeatures,
} from "../../game/scoring/features";
import { AudioError, type AudioProcessor, ffmpegAudio, withTempFile } from "../../infra/audio";
import { prisma } from "../../infra/prisma";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import {
  createPrismaSoundRepository,
  type SoundPatch,
  type SoundRepository,
  type SoundSummary,
} from "./repository";

export const SOUND_NAME_MAX_LENGTH = 60;
export const SOUND_ALIASES_MAX = 10;
export const SOUND_CATEGORY_MAX_LENGTH = 40;

const FORMATS: Record<string, { extension: string; type: string }> = {
  mp3: { extension: "mp3", type: "audio/mpeg" },
  wav: { extension: "wav", type: "audio/wav" },
  ogg: { extension: "ogg", type: "audio/ogg" },
  flac: { extension: "flac", type: "audio/flac" },
};

const DURATION_TOLERANCE_MS = 250;
const SILENCE_PEAK = 1e-4;

export type NewSoundInput = {
  file: Blob;
  name: string;
  aliases: string[];
  category: string | null;
};

export type SoundView = Omit<SoundSummary, "originalKey" | "playbackKey"> & {
  playbackUrl: string;
};

export type AddSoundError =
  | "FILE_TOO_LARGE"
  | "INVALID_AUDIO"
  | "UNSUPPORTED_FORMAT"
  | "SOUND_TOO_LONG"
  | "SILENT_SOUND"
  | "NO_ONSET"
  | "NAME_TAKEN";

export type AddSoundResult = { ok: true; sound: SoundView } | { ok: false; code: AddSoundError };

export type UpdateSoundResult =
  | { ok: true; sound: SoundView }
  | { ok: false; code: "SOUND_NOT_FOUND" | "NAME_TAKEN" };

export type SoundService = ReturnType<typeof createSoundService>;

export const playbackPath = (id: string) => `/sounds/${id}/playback.mp3`;
const playbackKey = (id: string) => `sounds/${id}/playback.mp3`;

async function orInvalid<T>(step: string, result: Promise<T>): Promise<T | null> {
  try {
    return await result;
  } catch (err) {
    if (!(err instanceof AudioError)) throw err;
    logger.warn({ err, step }, "Audio processing failed");
    return null;
  }
}

function peak(samples: Float32Array): number {
  let max = 0;
  for (const value of samples) max = Math.max(max, Math.abs(value));
  return max;
}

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

  async function store(input: NewSoundInput, path: string): Promise<AddSoundResult> {
    const probe = await audio.probe(path);
    if (!probe) return { ok: false, code: "INVALID_AUDIO" };
    const format = FORMATS[probe.format];
    if (!format) return { ok: false, code: "UNSUPPORTED_FORMAT" };
    if (probe.durationMs > limits.soundMaxDurationMs) return { ok: false, code: "SOUND_TOO_LONG" };

    // L'en-tête peut mentir sur la durée (MP3) : le décodage est coupé, puis la durée réelle vérifiée.
    const maxDurationMs = limits.soundMaxDurationMs + 2 * DURATION_TOLERANCE_MS;
    const samples = await orInvalid("decode", audio.decodeToPcm(path, maxDurationMs));
    if (!samples) return { ok: false, code: "INVALID_AUDIO" };
    // Avant le transcodage : sur un silence numérique, loudnorm fait planter l'encodeur MP3.
    if (peak(samples) < SILENCE_PEAK) return { ok: false, code: "SILENT_SOUND" };
    const features = extractFeatures(samples, FEATURES_SAMPLE_RATE);
    if (features.durationMs > limits.soundMaxDurationMs + DURATION_TOLERANCE_MS) {
      return { ok: false, code: "SOUND_TOO_LONG" };
    }
    if (features.onsets.length === 0) return { ok: false, code: "NO_ONSET" };
    const playback = await orInvalid("transcode", audio.transcodeForPlayback(path, maxDurationMs));
    if (!playback) return { ok: false, code: "INVALID_AUDIO" };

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
        durationMs: features.durationMs,
        features,
        featuresVersion: features.version,
      });
    } catch (err) {
      await Promise.allSettled([storage.delete(originalKey), storage.delete(playbackKey(id))]);
      throw err;
    }
    return { ok: true, sound: toView(sound) };
  }

  return {
    async add(input: NewSoundInput): Promise<AddSoundResult> {
      if (input.file.size > limits.soundMaxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
      if (await repository.findByName(input.name)) return { ok: false, code: "NAME_TAKEN" };
      return withTempFile(input.file, (path) => store(input, path));
    },

    async list(): Promise<SoundView[]> {
      return (await repository.list()).map(toView);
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

    activeSoundIds(): Promise<string[]> {
      return repository.listActiveIds();
    },

    referenceFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>> {
      return repository.findFeatures(ids);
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
