import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export class FfmpegError extends Error {}

const FFMPEG_TIMEOUT_MS = 30_000;

export async function runFfmpeg(command: string[]): Promise<ArrayBuffer> {
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe", timeout: FFMPEG_TIMEOUT_MS });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new FfmpegError(`${command[0]} exited with ${exitCode}: ${stderr.trim().slice(0, 500)}`);
  }
  return stdout;
}

export const localInput = (path: string) => ["-protocol_whitelist", "file", "-i", path];

export async function withTempFile<T>(data: Blob, use: (path: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "mimic-media-"));
  try {
    const path = join(directory, "input");
    await Bun.write(path, data);
    return await use(path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
