import { FEATURES_SAMPLE_RATE } from "../game/scoring/features";
import { FfmpegError, localInput, runFfmpeg } from "./ffmpeg";

type AudioProbe = { format: string; durationMs: number };

export interface AudioProcessor {
  probe(path: string): Promise<AudioProbe | null>;
  decodeToPcm(path: string, maxDurationMs: number): Promise<Float32Array>;
  transcodeForPlayback(path: string, maxDurationMs: number): Promise<ArrayBuffer>;
}

const PLAYBACK_LOUDNESS = "loudnorm=I=-16:TP=-1.5:LRA=11";

const cutAt = (maxDurationMs: number) => ["-t", String(maxDurationMs / 1000)];

export const ffmpegAudio: AudioProcessor = {
  async probe(path) {
    try {
      const output = await runFfmpeg([
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=format_name,duration",
        "-of",
        "json",
        ...localInput(path),
      ]);
      const { format } = JSON.parse(new TextDecoder().decode(output)) as {
        format?: { format_name?: string; duration?: string };
      };
      const durationMs = Math.round(Number(format?.duration) * 1000);
      if (!format?.format_name || !Number.isFinite(durationMs)) return null;
      return { format: format.format_name, durationMs };
    } catch (err) {
      if (err instanceof FfmpegError) return null;
      throw err;
    }
  },

  async decodeToPcm(path, maxDurationMs) {
    const output = await runFfmpeg([
      "ffmpeg",
      "-v",
      "error",
      ...localInput(path),
      ...cutAt(maxDurationMs),
      "-ac",
      "1",
      "-ar",
      String(FEATURES_SAMPLE_RATE),
      "-f",
      "f32le",
      "pipe:1",
    ]);
    return new Float32Array(output, 0, Math.floor(output.byteLength / 4));
  },

  transcodeForPlayback(path, maxDurationMs) {
    return encodeMp3(path, maxDurationMs, "128k", { output: ["-af", PLAYBACK_LOUDNESS] });
  },
};

export type TakeDemuxer = "matroska" | "ogg" | "mov";

/**
 * Démuxeur imposé (pas de détection sur un fichier envoyé par un joueur) et un seul thread.
 * Sans loudnorm : une prise peut être un silence numérique (micro coupé), qui fait planter l'encodeur.
 */
export function transcodeTake(
  path: string,
  maxDurationMs: number,
  demuxer: TakeDemuxer,
): Promise<ArrayBuffer> {
  return encodeMp3(path, maxDurationMs, "64k", {
    input: ["-threads", "1", "-f", demuxer],
    output: ["-threads", "1"],
  });
}

function encodeMp3(
  path: string,
  maxDurationMs: number,
  bitrate: string,
  { input = [], output = [] }: { input?: string[]; output?: string[] },
) {
  return runFfmpeg([
    "ffmpeg",
    "-v",
    "error",
    ...input,
    ...localInput(path),
    ...cutAt(maxDurationMs),
    "-vn",
    "-ac",
    "1",
    ...output,
    "-ar",
    "44100",
    "-c:a",
    "libmp3lame",
    "-b:a",
    bitrate,
    "-f",
    "mp3",
    "pipe:1",
  ]);
}
