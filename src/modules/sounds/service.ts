import { extractFeatures, FEATURES_SAMPLE_RATE } from "../../game/scoring/features";
import { AudioError, type AudioProcessor, ffmpegAudio, withTempFile } from "../../infra/audio";
import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import {
  createPrismaSoundRepository,
  type SoundPatch,
  type SoundRepository,
  type SoundSummary,
} from "./repository";

const FORMATS: Record<string, { extension: string; type: string }> = {
  mp3: { extension: "mp3", type: "audio/mpeg" },
  wav: { extension: "wav", type: "audio/wav" },
  ogg: { extension: "ogg", type: "audio/ogg" },
  flac: { extension: "flac", type: "audio/flac" },
};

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
  | "SILENT_SOUND";

export type AddSoundResult = { ok: true; sound: SoundView } | { ok: false; code: AddSoundError };

export type SoundService = ReturnType<typeof createSoundService>;

async function orInvalid<T>(result: Promise<T>): Promise<T | null> {
  try {
    return await result;
  } catch (err) {
    if (err instanceof AudioError) return null;
    throw err;
  }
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
    playbackUrl: storage.getUrl(playbackKey),
  });

  async function store(input: NewSoundInput, path: string): Promise<AddSoundResult> {
    const probe = await audio.probe(path);
    if (!probe) return { ok: false, code: "INVALID_AUDIO" };
    const format = FORMATS[probe.format];
    if (!format) return { ok: false, code: "UNSUPPORTED_FORMAT" };
    if (probe.durationMs > limits.soundMaxDurationMs) return { ok: false, code: "SOUND_TOO_LONG" };

    const samples = await orInvalid(audio.decodeToPcm(path));
    if (!samples) return { ok: false, code: "INVALID_AUDIO" };
    const features = extractFeatures(samples, FEATURES_SAMPLE_RATE);
    // Avant le transcodage : sur un silence numérique, loudnorm fait planter l'encodeur MP3.
    if (features.onsets.length === 0) return { ok: false, code: "SILENT_SOUND" };
    const playback = await orInvalid(audio.transcodeForPlayback(path));
    if (!playback) return { ok: false, code: "INVALID_AUDIO" };

    const id = newId();
    const originalKey = `sounds/${id}/original.${format.extension}`;
    const playbackKey = `sounds/${id}/playback.mp3`;
    try {
      await storage.upload(originalKey, input.file, format.type);
      await storage.upload(playbackKey, playback, "audio/mpeg");
      const sound = await repository.create({
        id,
        name: input.name,
        aliases: input.aliases,
        category: input.category,
        originalKey,
        playbackKey,
        durationMs: features.durationMs,
        features,
        featuresVersion: features.version,
      });
      return { ok: true, sound: toView(sound) };
    } catch (err) {
      await Promise.allSettled([storage.delete(originalKey), storage.delete(playbackKey)]);
      throw err;
    }
  }

  return {
    add(input: NewSoundInput): Promise<AddSoundResult> {
      if (input.file.size > limits.soundMaxBytes) {
        return Promise.resolve({ ok: false, code: "FILE_TOO_LARGE" });
      }
      return withTempFile(input.file, (path) => store(input, path));
    },

    async list(): Promise<SoundView[]> {
      return (await repository.list()).map(toView);
    },

    async update(id: string, patch: SoundPatch): Promise<SoundView | null> {
      const sound = await repository.update(id, patch);
      return sound && toView(sound);
    },
  };
}

export const soundService = createSoundService({
  repository: createPrismaSoundRepository(prisma),
  storage,
  audio: ffmpegAudio,
});
