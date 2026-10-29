import { describe, expect, test } from "bun:test";
import type { SoundFeatures } from "./features";
import { scoreRhythm } from "./rhythm";

function features(onsets: number[]): SoundFeatures {
  return { version: 1, sampleRate: 16_000, hopMs: 10, durationMs: 3000, pitch: [], onsets };
}

const reference = features([200, 700, 1200, 1700]);

describe("scoreRhythm", () => {
  test("donne 100 pour les mêmes onsets", () => {
    expect(scoreRhythm(reference, reference)).toEqual({
      score: 100,
      meanOffsetMs: 0,
      matched: 4,
      missed: 0,
      extra: 0,
    });
  });

  test("ignore le temps de réaction avant le premier onset", () => {
    expect(scoreRhythm(reference, features([900, 1400, 1900, 2400]))?.score).toBe(100);
  });

  test("calcule le retard moyen, recalé sur le premier onset", () => {
    expect(scoreRhythm(reference, features([200, 760, 1260, 1760]))).toEqual({
      score: 81,
      meanOffsetMs: 45,
      matched: 4,
      missed: 0,
      extra: 0,
    });
  });

  test("donne une avance moyenne négative", () => {
    expect(scoreRhythm(reference, features([200, 640, 1140, 1640]))?.meanOffsetMs).toBe(-45);
  });

  test("compte un onset manquant", () => {
    expect(scoreRhythm(reference, features([200, 700, 1700]))).toMatchObject({
      score: 86,
      matched: 3,
      missed: 1,
      extra: 0,
    });
  });

  test("compte un onset en trop", () => {
    expect(scoreRhythm(reference, features([200, 450, 700, 1200, 1700]))).toMatchObject({
      score: 89,
      matched: 4,
      missed: 0,
      extra: 1,
    });
  });

  test("n'apparie pas un onset au-delà de la tolérance", () => {
    const late = features([200, 850, 1200, 1700]);
    expect(scoreRhythm(reference, late)).toMatchObject({ matched: 3, missed: 1, extra: 1 });
    expect(scoreRhythm(reference, late, { toleranceMs: 200 })).toMatchObject({
      matched: 4,
      meanOffsetMs: 38,
    });
  });

  test("donne 0 sans onset dans l'imitation", () => {
    expect(scoreRhythm(reference, features([]))).toEqual({
      score: 0,
      meanOffsetMs: null,
      matched: 0,
      missed: 4,
      extra: 0,
    });
  });

  test("ne note pas le rythme d'une référence sans onset", () => {
    expect(scoreRhythm(features([]), reference)).toBeNull();
  });
});
