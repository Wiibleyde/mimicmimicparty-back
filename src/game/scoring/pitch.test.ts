import { describe, expect, test } from "bun:test";
import type { SoundFeatures } from "./features";
import { scorePitch } from "./pitch";

function features(pitch: (number | null)[]): SoundFeatures {
  return {
    version: 1,
    sampleRate: 16_000,
    hopMs: 10,
    durationMs: pitch.length * 10,
    pitch,
    onsets: [],
  };
}

const melody = (notes: number[], frames = 20) =>
  notes.flatMap((note) => Array.from({ length: frames }, () => note));

const scale = [60, 62, 64, 65, 67];
const reference = features(melody(scale));

describe("scorePitch", () => {
  test("donne 100 pour la même mélodie", () => {
    expect(scorePitch(reference, reference)).toEqual({
      score: 100,
      shiftSemitones: 0,
      meanErrorSemitones: 0,
    });
  });

  test.each([7, -12, 12])("ignore une transposition de %i demi-tons", (shift) => {
    const result = scorePitch(reference, features(melody(scale.map((note) => note + shift))));
    expect(result?.score).toBe(100);
    expect(result?.shiftSemitones).toBe(shift);
  });

  test("ignore le tempo et les silences de l'imitation", () => {
    const slow = [
      null,
      null,
      ...melody(scale.slice(0, 2), 40),
      null,
      ...melody(scale.slice(2), 40),
    ];
    expect(scorePitch(reference, features(slow))?.score).toBe(100);
  });

  test("pardonne une erreur d'octave sur une note", () => {
    const octaveJump = [60, 62, 76, 65, 67];
    expect(scorePitch(reference, features(melody(octaveJump)))?.score).toBe(100);
  });

  test("pardonne la moitié de la mélodie chantée à l'octave", () => {
    const sixNotes = features(melody([60, 62, 64, 65, 67, 69]));
    const halfUp = features(melody([60, 62, 64, 77, 79, 81]));
    expect(scorePitch(sixNotes, halfUp)?.score).toBe(100);
  });

  test("baisse le score avec l'écart moyen en demi-tons", () => {
    const offKey = [60.5, 61.5, 64.5, 64.5, 67.5];
    const result = scorePitch(reference, features(melody(offKey)));
    expect(result?.score).toBeGreaterThan(75);
    expect(result?.score).toBeLessThan(95);
  });

  test("donne un score bas pour la mélodie inversée", () => {
    const result = scorePitch(reference, features(melody(scale.toReversed())));
    expect(result?.score).toBeLessThan(30);
  });

  test.each([[[60]], [[60, 67]]])("donne un score bas pour une imitation monotone %p", (notes) => {
    const roundTrip = features(melody([60, 62, 64, 65, 67, 65, 64, 62, 60]));
    expect(scorePitch(roundTrip, features(melody(notes)))?.score).toBeLessThan(25);
  });

  test("donne 0 sans aucune trame voisée dans l'imitation", () => {
    expect(scorePitch(reference, features([null, null, null]))).toEqual({
      score: 0,
      shiftSemitones: null,
      meanErrorSemitones: null,
    });
  });

  test("pénalise une imitation trop courte", () => {
    const short = features(melody(scale, 2));
    const score = scorePitch(reference, short)?.score ?? 0;
    expect(score).toBeGreaterThan(25);
    expect(score).toBeLessThanOrEqual(33);
  });

  test("ne note pas le pitch d'une référence sans trame voisée", () => {
    expect(scorePitch(features([null, null]), reference)).toBeNull();
  });

  test("ne note pas le pitch d'une référence à note tenue", () => {
    const held = features(melody([60, 60.2, 59.9]));
    expect(scorePitch(held, features(melody([53.3])))).toBeNull();
  });

  test.each([0, -1, Number.NaN])("refuse un écart maximal de %p", (maxErrorSemitones) => {
    expect(() => scorePitch(reference, reference, { maxErrorSemitones })).toThrow(RangeError);
  });

  test("respecte l'écart maximal passé en option", () => {
    const offKey = features(melody(scale.map((note, i) => note + (i % 2 ? 1 : -1))));
    const strict = scorePitch(reference, offKey, { maxErrorSemitones: 1 });
    const lenient = scorePitch(reference, offKey, { maxErrorSemitones: 6 });
    expect(strict?.score).toBeLessThan(lenient?.score ?? 0);
  });
});
