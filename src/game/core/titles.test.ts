import { expect, test } from "bun:test";
import { awardTitles } from "./titles";

test("aucun vote : aucun titre", () => {
  expect(awardTitles(new Map(), ["a", "b"])).toEqual([]);
});

test("ignore les votes de ou vers un joueur absent", () => {
  const votes = new Map([
    ["a", "z"],
    ["z", "b"],
  ]);
  expect(awardTitles(votes, ["a", "b"])).toEqual([]);
});
