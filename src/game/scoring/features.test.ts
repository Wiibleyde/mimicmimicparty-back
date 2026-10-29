import { describe, expect, test } from "bun:test";
import { extractFeatures } from "./features";

const SAMPLE_RATE = 16_000;

type Segment = { startMs: number; durationMs: number; frequency: number };

function signal(totalMs: number, segments: Segment[], sampleRate = SAMPLE_RATE): Float32Array {
  const samples = new Float32Array((totalMs * sampleRate) / 1000);
  for (const { startMs, durationMs, frequency } of segments) {
    const start = (startMs * sampleRate) / 1000;
    const end = Math.min(samples.length, start + (durationMs * sampleRate) / 1000);
    for (let i = start; i < end; i++) {
      samples[i] = 0.5 * Math.sin((2 * Math.PI * frequency * (i - start)) / sampleRate);
    }
  }
  return samples;
}

const tone = (frequency: number, durationMs = 1000, sampleRate = SAMPLE_RATE) =>
  signal(durationMs, [{ startMs: 0, durationMs, frequency }], sampleRate);

function noise(durationMs: number): Float32Array {
  let seed = 42;
  return Float32Array.from({ length: (durationMs * SAMPLE_RATE) / 1000 }, () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return (seed / 2_147_483_648 - 0.5) * 0.6;
  });
}

const middle = (pitch: (number | null)[]) => pitch.slice(5, -5);

describe("extractFeatures", () => {
  test("produit le format versionné, une trame de pitch toutes les 10 ms", () => {
    const features = extractFeatures(tone(440, 1500), SAMPLE_RATE);
    expect(features).toMatchObject({ version: 1, sampleRate: 16_000, hopMs: 10, durationMs: 1500 });
    expect(features.pitch).toHaveLength(150);
  });

  test.each([
    [220, 57],
    [440, 69],
    [880, 81],
  ])("donne le demi-ton MIDI d'un sinus à %i Hz", (frequency, midi) => {
    const { pitch } = extractFeatures(tone(frequency), SAMPLE_RATE);
    for (const value of middle(pitch)) {
      expect(value).not.toBeNull();
      expect(Math.abs((value ?? 0) - midi)).toBeLessThan(0.1);
    }
  });

  test("rééchantillonne une entrée à 48 kHz", () => {
    const features = extractFeatures(tone(440, 1000, 48_000), 48_000);
    expect(features.durationMs).toBe(1000);
    expect(features.pitch).toHaveLength(100);
    for (const value of middle(features.pitch)) {
      expect(Math.abs((value ?? 0) - 69)).toBeLessThan(0.1);
    }
  });

  test("ne donne ni pitch ni onset pour un silence", () => {
    const features = extractFeatures(new Float32Array(SAMPLE_RATE), SAMPLE_RATE);
    expect(features.pitch.every((value) => value === null)).toBe(true);
    expect(features.onsets).toEqual([]);
  });

  test("ne donne pas de pitch pour un bruit blanc", () => {
    const { pitch } = extractFeatures(noise(1000), SAMPLE_RATE);
    expect(pitch.every((value) => value === null)).toBe(true);
  });

  test("détecte le début de chaque bip à 15 ms près", () => {
    const starts = [100, 600, 1100];
    const beeps = starts.map((startMs) => ({ startMs, durationMs: 200, frequency: 440 }));
    const { onsets } = extractFeatures(signal(1500, beeps), SAMPLE_RATE);
    expect(onsets).toHaveLength(starts.length);
    onsets.forEach((onset, i) => {
      expect(Math.abs(onset - (starts[i] ?? 0))).toBeLessThanOrEqual(15);
    });
  });

  test("ne détecte qu'un onset sur un son tenu", () => {
    const { onsets } = extractFeatures(tone(330, 2000), SAMPLE_RATE);
    expect(onsets).toEqual([0]);
  });

  test("marque comme non voisées les trames entre deux notes", () => {
    const notes = [
      { startMs: 0, durationMs: 300, frequency: 440 },
      { startMs: 600, durationMs: 300, frequency: 660 },
    ];
    const { pitch } = extractFeatures(signal(900, notes), SAMPLE_RATE);
    expect(pitch.slice(35, 55).every((value) => value === null)).toBe(true);
    expect(Math.abs((pitch[75] ?? 0) - 76.02)).toBeLessThan(0.1);
  });
});
