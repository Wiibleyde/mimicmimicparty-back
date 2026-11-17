import { describe, expect, test } from "bun:test";
import type { GameMode } from "./machine";
import { drawSounds } from "./sounds";

const mode: GameMode = {
  id: "test",
  rounds: 3,
  durations: { listeningMs: 1, imitatingMs: 1, resultsMs: 1 },
};

function sequence(...values: number[]) {
  return () => values.shift() ?? 0;
}

describe("drawSounds", () => {
  test("tire un son du catalogue par round", () => {
    expect(drawSounds(["a", "b", "c"], mode, sequence(0.9, 0, 0.5))).toEqual(["c", "a", "b"]);
  });

  test("peut tirer plusieurs fois le même son", () => {
    expect(drawSounds(["a"], mode, Math.random)).toEqual(["a", "a", "a"]);
  });

  test("refuse un catalogue vide", () => {
    expect(drawSounds([], mode, Math.random)).toBeNull();
  });
});
