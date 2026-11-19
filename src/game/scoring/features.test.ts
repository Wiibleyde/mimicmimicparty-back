import { describe, expect, test } from "bun:test";
import { extractFeatures } from "./features";

const SAMPLE_RATE = 16_000;

type Segment = {
  startMs: number;
  durationMs: number;
  frequency: number;
  amplitude?: number;
  attackMs?: number;
};

function signal(totalMs: number, segments: Segment[], sampleRate = SAMPLE_RATE): Float32Array {
  const samples = new Float32Array(Math.round((totalMs * sampleRate) / 1000));
  for (const { startMs, durationMs, frequency, amplitude = 0.5, attackMs = 0 } of segments) {
    const start = Math.round((startMs * sampleRate) / 1000);
    const end = Math.min(samples.length, start + Math.round((durationMs * sampleRate) / 1000));
    const attack = (attackMs * sampleRate) / 1000;
    for (let i = start; i < end; i++) {
      const gain = attack === 0 ? 1 : Math.min(1, (i - start) / attack);
      samples[i] =
        amplitude * gain * Math.sin((2 * Math.PI * frequency * (i - start)) / sampleRate);
    }
  }
  return samples;
}

const tone = (frequency: number, durationMs = 1000, sampleRate = SAMPLE_RATE) =>
  signal(durationMs, [{ startMs: 0, durationMs, frequency }], sampleRate);

const expectOnsetsNear = (onsets: number[], expected: number[], toleranceMs = 15) => {
  expect(onsets).toHaveLength(expected.length);
  onsets.forEach((onset, i) => {
    expect(Math.abs(onset - (expected[i] ?? 0))).toBeLessThanOrEqual(toleranceMs);
  });
};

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
    [1500, 90.24],
  ])("donne le demi-ton MIDI d'un sinus à %i Hz", (frequency, midi) => {
    const { pitch } = extractFeatures(tone(frequency), SAMPLE_RATE);
    for (const value of middle(pitch)) {
      expect(value).not.toBeNull();
      expect(Math.abs((value ?? 0) - midi)).toBeLessThan(0.1);
    }
  });

  test.each([44_100, 48_000])("rééchantillonne une entrée à %i Hz", (sampleRate) => {
    const features = extractFeatures(tone(440, 1000, sampleRate), sampleRate);
    expect(features.durationMs).toBe(1000);
    expect(features.pitch).toHaveLength(100);
    for (const value of middle(features.pitch)) {
      expect(Math.abs((value ?? 0) - 69)).toBeLessThan(0.1);
    }
  });

  test.each([
    [8000, 300],
    [11_025, 1900],
  ])("suréchantillonne une entrée à %i Hz (sinus à %i Hz)", (sampleRate, frequency) => {
    const { pitch } = extractFeatures(tone(frequency, 1000, sampleRate), sampleRate);
    const midi = 69 + 12 * Math.log2(frequency / 440);
    for (const value of middle(pitch)) {
      expect(Math.abs((value ?? 0) - midi)).toBeLessThan(0.1);
    }
  });

  test.each([0, -1, Number.NaN, 1_000_000])(
    "refuse une fréquence d'échantillonnage de %p",
    (rate) => {
      expect(() => extractFeatures(tone(440), rate)).toThrow(RangeError);
    },
  );

  test("renvoie des features vides pour une entrée de moins de 10 ms", () => {
    expect(extractFeatures(new Float32Array(100), SAMPLE_RATE)).toMatchObject({
      durationMs: 6,
      pitch: [],
      onsets: [],
    });
  });

  test("ignore un échantillon non fini", () => {
    const samples = tone(440);
    samples[8000] = Number.NaN;
    const { pitch, onsets } = extractFeatures(samples, SAMPLE_RATE);
    expect(pitch.every((value) => value === null || Number.isFinite(value))).toBe(true);
    expect(onsets).toEqual([0]);
  });

  test("analyse un son enregistré faiblement", () => {
    const quiet = signal(1000, [
      { startMs: 100, durationMs: 800, frequency: 440, amplitude: 0.01 },
    ]);
    const { pitch, onsets } = extractFeatures(quiet, SAMPLE_RATE);
    expect(Math.abs((pitch[50] ?? 0) - 69)).toBeLessThan(0.1);
    expectOnsetsNear(onsets, [100]);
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

  test("voise un son bruité avec un seuil de clarté plus haut", () => {
    const hiss = noise(1000);
    const noisy = hiss.map(
      (value, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE) + 0.5 * value,
    );
    const voiced = (yinThreshold?: number) =>
      extractFeatures(noisy, SAMPLE_RATE, { yinThreshold }).pitch.filter((value) => value !== null)
        .length;
    expect(voiced()).toBe(0);
    expect(voiced(0.3)).toBeGreaterThan(90);
  });

  test.each([0, 1, Number.NaN])("refuse un seuil de clarté de %p", (yinThreshold) => {
    expect(() => extractFeatures(tone(440), SAMPLE_RATE, { yinThreshold })).toThrow(RangeError);
  });

  test("détecte le début de chaque bip à 15 ms près", () => {
    const starts = [100, 600, 1100];
    const beeps = starts.map((startMs) => ({ startMs, durationMs: 200, frequency: 440 }));
    const { onsets } = extractFeatures(signal(1500, beeps), SAMPLE_RATE);
    expectOnsetsNear(onsets, starts);
  });

  test.each([50, 80, 120, 150])("détecte des notes avec une attaque de %i ms", (attackMs) => {
    const starts = [100, 600, 1100, 1600];
    const notes = starts.map((startMs) => ({ startMs, durationMs: 350, frequency: 220, attackMs }));
    const { onsets } = extractFeatures(signal(2000, notes), SAMPLE_RATE);
    expectOnsetsNear(onsets, starts, 30);
  });

  test("détecte une note 20 dB plus faible que la précédente", () => {
    const notes = [
      { startMs: 100, durationMs: 400, frequency: 330 },
      { startMs: 700, durationMs: 400, frequency: 330, amplitude: 0.05 },
    ];
    const { onsets } = extractFeatures(signal(1200, notes), SAMPLE_RATE);
    expectOnsetsNear(onsets, [100, 700]);
  });

  test("ne détecte qu'un onset sur un son tenu", () => {
    const { onsets } = extractFeatures(tone(330, 2000), SAMPLE_RATE);
    expect(onsets).toEqual([0]);
  });

  test("ne détecte pas d'onset dans un trémolo", () => {
    const samples = tone(330, 2000).map(
      (value, i) => value * (1 + 0.2 * Math.sin((2 * Math.PI * 5 * i) / SAMPLE_RATE)),
    );
    expect(extractFeatures(samples, SAMPLE_RATE).onsets).toEqual([0]);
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
