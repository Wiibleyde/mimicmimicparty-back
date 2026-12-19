import { describe, expect, test } from "bun:test";
import { drawSounds, requiredSounds } from "./sound-draw";
import type { GameMode } from "./types";

const freeMode: GameMode = {
  id: "classic",
  rounds: 3,
  minPlayers: 1,
  uniqueSounds: false,
  durations: {
    wheelMs: 1,
    listeningMs: 1,
    countdownMs: 0,
    imitatingMs: 1,
    submitGraceMs: 1,
    revealPaddingMs: 1,
    takeListeningPaddingMs: 5,
    resultsMs: 1,
    funnyVoteMs: 1,
  },
};
const uniqueMode: GameMode = { ...freeMode, uniqueSounds: true };

function sequence(...values: number[]) {
  return () => values.shift() ?? 0;
}

describe("drawSounds", () => {
  test("tire un son du catalogue par round", () => {
    expect(drawSounds(["a", "b", "c"], freeMode, sequence(0.9, 0, 0.5))).toEqual(["c", "a", "b"]);
  });

  test("tirage libre : peut tirer plusieurs fois le même son", () => {
    expect(drawSounds(["a"], freeMode, Math.random)).toEqual(["a", "a", "a"]);
    expect(drawSounds(["a", "b"], freeMode, () => 0)).toEqual(["a", "a", "a"]);
  });

  test("sons uniques : ne tire jamais deux fois le même son", () => {
    expect(drawSounds(["a", "b", "c"], uniqueMode, () => 0)).toEqual(["a", "b", "c"]);
    expect(drawSounds(["a", "b", "c", "d"], uniqueMode, () => 0.99)).toEqual(["d", "c", "b"]);
    for (let i = 0; i < 50; i++) {
      const drawn = drawSounds(["a", "b", "c", "d"], uniqueMode, Math.random) ?? [];
      expect(new Set(drawn).size).toBe(3);
    }
  });

  test("refuse un catalogue vide", () => {
    expect(drawSounds([], freeMode, Math.random)).toBeNull();
  });

  test("sons uniques : refuse un catalogue plus petit que le nombre de rounds", () => {
    expect(drawSounds(["a", "b"], uniqueMode, Math.random)).toBeNull();
  });
});

describe("requiredSounds", () => {
  test("un son suffit en tirage libre, un par round en sons uniques", () => {
    expect(requiredSounds(freeMode)).toBe(1);
    expect(requiredSounds(uniqueMode)).toBe(3);
  });
});
