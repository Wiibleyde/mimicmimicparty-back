import { describe, expect, test } from "bun:test";
import {
  extractFeatures,
  FEATURES_SAMPLE_RATE,
  type SoundFeatures,
} from "../game/scoring/features";
import { describeFeaturesError, featuresSchema } from "./features-schema";
import { limits } from "./limits";

const valid: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1000,
  pitch: [60, null, 61.5],
  onsets: [0, 120, 500],
};

function error(features: unknown): string {
  const result = featuresSchema.safeParse(features);
  if (result.success) throw new Error("expected invalid features");
  return describeFeaturesError(result.error);
}

describe("featuresSchema", () => {
  test("accepte des features valides à 10 et 20 ms", () => {
    expect(featuresSchema.parse(valid)).toEqual(valid);
    expect(featuresSchema.safeParse({ ...valid, hopMs: 10 }).success).toBe(true);
  });

  test("accepte une prise de durée maximale sans onset ni pitch", () => {
    const features = { ...valid, durationMs: limits.takeMaxDurationMs, pitch: [], onsets: [] };
    expect(featuresSchema.safeParse(features).success).toBe(true);
  });

  test("accepte les features extraites d'une référence de durée maximale", () => {
    const samples = Float32Array.from(
      { length: ((limits.soundMaxDurationMs + 250) * FEATURES_SAMPLE_RATE) / 1000 },
      (_, i) => (i % 8_000 < 2_000 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000) : 0),
    );
    const reference = extractFeatures(samples, FEATURES_SAMPLE_RATE);
    expect(reference.onsets.length).toBeGreaterThan(20);
    expect(featuresSchema.safeParse(reference).success).toBe(true);
  });

  test.each([
    ["version", { ...valid, version: 2 }, "features.version"],
    ["sampleRate", { ...valid, sampleRate: 44_100 }, "features.sampleRate"],
    ["hopMs", { ...valid, hopMs: 15 }, "features.hopMs"],
    ["durationMs nulle", { ...valid, durationMs: 0 }, "features.durationMs"],
    [
      "durationMs trop longue",
      { ...valid, durationMs: limits.takeMaxDurationMs + 1 },
      "features.durationMs",
    ],
    ["pitch hors plage MIDI", { ...valid, pitch: [200] }, "features.pitch.0"],
    ["pitch non numérique", { ...valid, pitch: ["a"] }, "features.pitch.0"],
    ["pitch trop long", { ...valid, pitch: Array(52).fill(60) }, "features.pitch"],
    ["onset négatif", { ...valid, onsets: [-1] }, "features.onsets.0"],
    ["onset après la fin", { ...valid, onsets: [1001] }, "features.onsets.0"],
    ["onsets non triés", { ...valid, onsets: [100, 50] }, "features.onsets.1"],
    ["onsets en double", { ...valid, onsets: [100, 100] }, "features.onsets.1"],
    [
      "onsets à moins de 50 ms",
      { ...valid, onsets: [100, 149] },
      "features.onsets.1: must be at least 50 ms after the previous onset",
    ],
    ["features absentes", undefined, "features:"],
  ])("rejette %s", (_, features, message) => {
    expect(error(features)).toStartWith(message);
  });

  test("une prise maximale réaliste à 20 ms tient dans un message WebSocket", () => {
    const durationMs = limits.takeMaxDurationMs;
    const features = {
      ...valid,
      durationMs,
      pitch: Array.from({ length: durationMs / 20 + 1 }, () => 107.55),
      onsets: Array.from({ length: durationMs / 50 }, (_, i) => i * 50 + 10),
    };
    expect(featuresSchema.safeParse(features).success).toBe(true);
    const message = JSON.stringify({
      type: "imitation_submitted",
      payload: { roundId: crypto.randomUUID(), features },
    });
    expect(message.length).toBeLessThan(limits.wsPayloadMaxBytes);
  });
});
