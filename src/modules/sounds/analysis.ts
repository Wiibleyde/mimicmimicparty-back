import type { SoundFeatures } from "../../game/scoring/features";
import type { AudioProcessor } from "../../infra/audio";
import { FfmpegError } from "../../infra/ffmpeg";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import { createAnalysisQueue } from "./analysis-queue";
import { extractFeaturesInWorker } from "./features-extraction";

type SoundFormat = { extension: string; type: string };

const FORMATS: Record<string, SoundFormat> = {
  mp3: { extension: "mp3", type: "audio/mpeg" },
  wav: { extension: "wav", type: "audio/wav" },
  ogg: { extension: "ogg", type: "audio/ogg" },
  flac: { extension: "flac", type: "audio/flac" },
};

export const audioTypeOfKey = (key: string) =>
  FORMATS[key.split(".").pop() ?? ""]?.type ?? "application/octet-stream";

const DURATION_TOLERANCE_MS = 250;
const SILENCE_PEAK = 1e-4;

export type AnalysisError =
  | "INVALID_AUDIO"
  | "UNSUPPORTED_FORMAT"
  | "SOUND_TOO_LONG"
  | "SILENT_SOUND"
  | "NO_ONSET"
  | "SERVER_BUSY";

type SoundCheck =
  | { ok: true; format: SoundFormat; features: SoundFeatures }
  | { ok: false; code: AnalysisError };

export type SoundAnalysis =
  | { ok: true; format: SoundFormat; features: SoundFeatures; playback: ArrayBuffer }
  | { ok: false; code: AnalysisError };

// L'en-tête peut mentir sur la durée (MP3) : le décodage est coupé, puis la durée réelle vérifiée.
const DECODE_MAX_DURATION_MS = limits.soundMaxDurationMs + 2 * DURATION_TOLERANCE_MS;

// Une seule file pour tous les envois (joueurs et admin) : les conversions de prises gardent du processeur.
// Chaque envoi en attente garde son fichier (5 Mio au plus) en mémoire et sur le disque.
const enqueue = createAnalysisQueue({ maxRunning: 2, maxWaiting: 8 });

async function orInvalid<T>(step: string, result: Promise<T>): Promise<T | null> {
  try {
    return await result;
  } catch (err) {
    if (!(err instanceof FfmpegError)) throw err;
    logger.warn({ err, step }, "Audio processing failed");
    return null;
  }
}

function peak(samples: Float32Array): number {
  let max = 0;
  for (const value of samples) max = Math.max(max, Math.abs(value));
  return max;
}

async function check(audio: AudioProcessor, path: string): Promise<SoundCheck> {
  const probe = await audio.probe(path);
  if (!probe) return { ok: false, code: "INVALID_AUDIO" };
  const format = FORMATS[probe.format];
  if (!format) return { ok: false, code: "UNSUPPORTED_FORMAT" };
  if (probe.durationMs > limits.soundMaxDurationMs) return { ok: false, code: "SOUND_TOO_LONG" };

  const samples = await orInvalid("decode", audio.decodeToPcm(path, DECODE_MAX_DURATION_MS));
  if (!samples) return { ok: false, code: "INVALID_AUDIO" };
  // Avant le transcodage : sur un silence numérique, loudnorm fait planter l'encodeur MP3.
  if (peak(samples) < SILENCE_PEAK) return { ok: false, code: "SILENT_SOUND" };
  const features = await extractFeaturesInWorker(samples);
  if (features.durationMs > limits.soundMaxDurationMs + DURATION_TOLERANCE_MS) {
    return { ok: false, code: "SOUND_TOO_LONG" };
  }
  if (features.onsets.length === 0) return { ok: false, code: "NO_ONSET" };
  return { ok: true, format, features };
}

async function analyze(audio: AudioProcessor, path: string): Promise<SoundAnalysis> {
  const checked = await check(audio, path);
  if (!checked.ok) return checked;
  const playback = await orInvalid(
    "transcode",
    audio.transcodeForPlayback(path, DECODE_MAX_DURATION_MS),
  );
  if (!playback) return { ok: false, code: "INVALID_AUDIO" };
  return { ...checked, playback };
}

export const checkSound = (audio: AudioProcessor, path: string): Promise<SoundCheck> =>
  enqueue(() => check(audio, path));

export const analyzeSound = (audio: AudioProcessor, path: string): Promise<SoundAnalysis> =>
  enqueue(() => analyze(audio, path));
