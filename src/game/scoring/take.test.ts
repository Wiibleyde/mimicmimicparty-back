import { describe, expect, test } from "bun:test";
import type { SoundFeatures } from "./features";
import { NOT_SUBMITTED, roundResults, scoreTake } from "./take";

const scale = [60, 62, 64, 65, 67];

function features(
  notes: number[],
  onsets: number[],
  { hopMs = 10, framesPerNote = 20 } = {},
): SoundFeatures {
  const pitch = notes.flatMap((note) => Array.from({ length: framesPerNote }, () => note));
  return {
    version: 1,
    sampleRate: 16_000,
    hopMs,
    durationMs: pitch.length * hopMs,
    pitch,
    onsets,
  };
}

const onsets = [0, 200, 400, 600, 800];
const reference = features(scale, onsets);

describe("scoreTake", () => {
  test("donne 100 pour la même prise", () => {
    expect(scoreTake(reference, reference)).toEqual({ total: 100, pitch: 100, rhythm: 100 });
  });

  test("pondère 70 % pitch et 30 % rythme, arrondi à l'entier", () => {
    expect(scoreTake(reference, features(scale, [300]))).toEqual({
      total: 80,
      pitch: 100,
      rhythm: 33,
    });
  });

  test("compte le rythme à 100 % quand le pitch est null", () => {
    const flat = features([60, 60, 60, 60, 60], onsets);
    expect(scoreTake(flat, features([60], [300]))).toEqual({
      total: 33,
      pitch: null,
      rhythm: 33,
    });
  });

  test("compte le pitch à 100 % quand le rythme est null", () => {
    expect(scoreTake(features(scale, []), features(scale, [300]))).toEqual({
      total: 100,
      pitch: 100,
      rhythm: null,
    });
  });

  test("donne 0 quand les deux critères sont null", () => {
    const flat = features([60], []);
    expect(scoreTake(flat, flat)).toEqual({ total: 0, pitch: null, rhythm: null });
  });

  test("donne 0 sans imitation soumise", () => {
    expect(scoreTake(reference, null)).toEqual({ total: 0, pitch: null, rhythm: null });
  });

  test("ne dépend pas du pas de l'imitation (20 ms contre 10 ms pour la référence)", () => {
    const at10 = features(scale, onsets, { hopMs: 10, framesPerNote: 8 });
    const at20 = features(scale, onsets, { hopMs: 20, framesPerNote: 4 });
    const fine = scoreTake(reference, at10);
    const coarse = scoreTake(reference, at20);
    expect(coarse.rhythm).toBe(fine.rhythm);
    expect(Math.abs((coarse.pitch ?? 0) - (fine.pitch ?? 0))).toBeLessThanOrEqual(1);
    expect(coarse.pitch).toBeGreaterThan(95);
  });

  test("transmet les réglages de pitch et de rythme", () => {
    const offKey = features([60, 62, 65, 65, 67], onsets);
    const strictPitch = scoreTake(reference, offKey, { pitch: { maxErrorSemitones: 0.5 } });
    expect(strictPitch.pitch).toBeLessThan(scoreTake(reference, offKey).pitch ?? 0);
    const offbeat = features(scale, [0, 260, 400, 660, 800]);
    const strictRhythm = scoreTake(reference, offbeat, { rhythm: { toleranceMs: 30 } });
    expect(strictRhythm.rhythm).toBeLessThan(scoreTake(reference, offbeat).rhythm ?? 0);
  });
});

describe("roundResults", () => {
  test("renvoie le score de chaque joueur, 0 pour celui qui n'a pas soumis", () => {
    const take = { total: 80, pitch: 100, rhythm: 33 };
    expect(roundResults("round-0", ["a", "b"], { a: take })).toEqual({
      roundId: "round-0",
      scores: { a: take, b: NOT_SUBMITTED },
    });
  });
});
