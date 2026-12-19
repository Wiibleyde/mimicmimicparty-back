import { describe, expect, test } from "bun:test";
import { extractFeatures, FEATURES_SAMPLE_RATE } from "../game/scoring/features";
import { ffmpegAudio } from "./audio";
import { withTempFile } from "./ffmpeg";

const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;

function wav(samples: Float32Array, sampleRate: number): Blob {
  const header = new DataView(new ArrayBuffer(44));
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  header.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, "data");
  header.setUint32(40, samples.length * 2, true);
  const pcm = Int16Array.from(samples, (value) => Math.round(value * 32_767));
  return new Blob([header.buffer, pcm.buffer], { type: "audio/wav" });
}

const sampleRate = 44_100;
const MAX_MS = 15_000;
const beeps = wav(
  Float32Array.from({ length: sampleRate }, (_, i) => {
    const ms = (i / sampleRate) * 1000;
    const on = (ms >= 100 && ms < 300) || (ms >= 600 && ms < 800);
    return on ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate) : 0;
  }),
  sampleRate,
);

describe.skipIf(!hasFfmpeg)("ffmpegAudio", () => {
  test("lit le format et la durée réels", async () => {
    const probe = await withTempFile(beeps, (path) => ffmpegAudio.probe(path));
    expect(probe).toEqual({ format: "wav", durationMs: 1000 });
  });

  test.each([
    ["mp3", "mp3"],
    ["ogg", "ogg"],
    ["flac", "flac"],
  ])("reconnaît un fichier %s", async (extension, format) => {
    const converted = await withTempFile(beeps, async (path) => {
      const output = `${path}.${extension}`;
      Bun.spawnSync(["ffmpeg", "-v", "error", "-i", path, output]);
      return new Blob([await Bun.file(output).arrayBuffer()]);
    });
    const probe = await withTempFile(converted, (path) => ffmpegAudio.probe(path));
    expect(probe?.format).toBe(format);
  });

  test("renvoie null pour un fichier qui n'est pas de l'audio", async () => {
    const probe = await withTempFile(new Blob(["pas un son"]), (path) => ffmpegAudio.probe(path));
    expect(probe).toBeNull();
  });

  test("décode en mono 16 kHz exploitable par extractFeatures", async () => {
    const samples = await withTempFile(beeps, (path) => ffmpegAudio.decodeToPcm(path, MAX_MS));
    expect(Math.abs(samples.length - FEATURES_SAMPLE_RATE)).toBeLessThan(16);
    const { onsets, pitch } = extractFeatures(samples, FEATURES_SAMPLE_RATE);
    expect(onsets.map((onset) => Math.round(onset / 100) * 100)).toEqual([100, 600]);
    expect(Math.abs((pitch[20] ?? 0) - 69)).toBeLessThan(0.1);
  });

  test("produit un MP3 de lecture", async () => {
    const playback = await withTempFile(beeps, (path) =>
      ffmpegAudio.transcodeForPlayback(path, MAX_MS),
    );
    const probe = await withTempFile(new Blob([playback]), (path) => ffmpegAudio.probe(path));
    expect(probe?.format).toBe("mp3");
    expect(Math.abs((probe?.durationMs ?? 0) - 1000)).toBeLessThan(100);
  });

  test("coupe le décodage et le transcodage à la durée maximale", async () => {
    const long = wav(new Float32Array(3 * sampleRate).fill(0.1), sampleRate);
    const [samples, playback] = await withTempFile(long, (path) =>
      Promise.all([
        ffmpegAudio.decodeToPcm(path, 1000),
        ffmpegAudio.transcodeForPlayback(path, 1000),
      ]),
    );
    expect(samples.length).toBe(FEATURES_SAMPLE_RATE);
    const probe = await withTempFile(new Blob([playback]), (path) => ffmpegAudio.probe(path));
    expect(probe?.durationMs ?? 0).toBeLessThan(1100);
  });
});
