import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEATURES_SAMPLE_RATE } from "../game/scoring/features";

export type AudioProbe = { format: string; durationMs: number };

export interface AudioProcessor {
  probe(path: string): Promise<AudioProbe | null>;
  decodeToPcm(path: string, maxDurationMs: number): Promise<Float32Array>;
  transcodeForPlayback(path: string, maxDurationMs: number): Promise<ArrayBuffer>;
}

export class AudioError extends Error {}

const FFMPEG_TIMEOUT_MS = 30_000;
const PLAYBACK_LOUDNESS = "loudnorm=I=-16:TP=-1.5:LRA=11";

async function run(command: string[]): Promise<ArrayBuffer> {
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe", timeout: FFMPEG_TIMEOUT_MS });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new AudioError(`${command[0]} exited with ${exitCode}: ${stderr.trim().slice(0, 500)}`);
  }
  return stdout;
}

const localInput = (path: string) => ["-protocol_whitelist", "file", "-i", path];
const cutAt = (maxDurationMs: number) => ["-t", String(maxDurationMs / 1000)];

export const ffmpegAudio: AudioProcessor = {
  async probe(path) {
    try {
      const output = await run([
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
      if (err instanceof AudioError) return null;
      throw err;
    }
  },

  async decodeToPcm(path, maxDurationMs) {
    const output = await run([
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
  return run([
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

export async function withTempFile<T>(data: Blob, use: (path: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "mimic-sound-"));
  try {
    const path = join(directory, "input");
    await Bun.write(path, data);
    return await use(path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
