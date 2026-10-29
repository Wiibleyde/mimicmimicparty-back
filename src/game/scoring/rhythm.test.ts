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
      shiftMs: 0,
      meanOffsetMs: 0,
      matched: 4,
      missed: 0,
      extra: 0,
    });
  });

  test("ignore le temps de réaction du joueur et le renvoie dans shiftMs", () => {
    expect(scoreRhythm(reference, features([900, 1400, 1900, 2400]))).toMatchObject({
      score: 100,
      shiftMs: 700,
      meanOffsetMs: 0,
    });
  });

  test("renvoie un retard uniforme dans shiftMs et non dans meanOffsetMs", () => {
    expect(scoreRhythm(reference, features([280, 780, 1280, 1780]))).toMatchObject({
      shiftMs: 80,
      meanOffsetMs: 0,
    });
  });

  test("calcule le retard moyen d'une note en retard", () => {
    expect(scoreRhythm(reference, features([200, 760, 1200, 1700]))).toEqual({
      score: 94,
      shiftMs: 0,
      meanOffsetMs: 15,
      matched: 4,
      missed: 0,
      extra: 0,
    });
  });

  test("recale sur la majorité des notes quand la première est en avance", () => {
    expect(scoreRhythm(reference, features([140, 700, 1200, 1700]))).toMatchObject({
      score: 94,
      meanOffsetMs: -15,
    });
  });

  test("ignore un bruit avant la première note", () => {
    expect(scoreRhythm(reference, features([600, 900, 1400, 1900, 2400]))).toEqual({
      score: 89,
      shiftMs: 700,
      meanOffsetMs: 0,
      matched: 4,
      missed: 0,
      extra: 1,
    });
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

  test("saute un onset manquant au lieu d'apparier les notes dans l'ordre", () => {
    expect(scoreRhythm(features([0, 164, 288]), features([0, 306, 462]))).toMatchObject({
      score: 66,
      matched: 2,
      missed: 1,
      extra: 1,
    });
  });

  test("apparie un onset à la limite exacte de la tolérance", () => {
    expect(scoreRhythm(features([0, 500, 1000]), features([0, 500, 1120]))).toMatchObject({
      score: 83,
      matched: 3,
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
      shiftMs: null,
      meanOffsetMs: null,
      matched: 0,
      missed: 4,
      extra: 0,
    });
  });

  test("ne note pas le rythme d'une référence sans onset", () => {
    expect(scoreRhythm(features([]), reference)).toBeNull();
  });

  test.each([0, -1, Number.NaN])("refuse une tolérance de %p", (toleranceMs) => {
    expect(() => scoreRhythm(reference, reference, { toleranceMs })).toThrow(RangeError);
  });
});
