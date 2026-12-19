import { expect, test } from "bun:test";
import { awardTitles, computeTitles, type PlayerStats } from "./titles";

const noRounds = { roundTotals: [], roundTakes: [] };
const stats = (playerId: string, values: Partial<PlayerStats> = {}): PlayerStats => ({
  playerId,
  total: 100,
  pitch: null,
  rhythm: null,
  offsetMs: null,
  ...values,
});

test("aucun vote : aucun titre", () => {
  expect(awardTitles({ ...noRounds, funnyVotes: new Map(), playerIds: ["a", "b"] })).toEqual([]);
});

test("ignore les votes de ou vers un joueur absent", () => {
  const funnyVotes = new Map([
    ["a", "z"],
    ["z", "b"],
  ]);
  expect(awardTitles({ ...noRounds, funnyVotes, playerIds: ["a", "b"] })).toEqual([]);
});

test("un seul joueur : aucun titre automatique", () => {
  expect(computeTitles([stats("a", { pitch: 100, rhythm: 100, offsetMs: 900 })])).toEqual([]);
});

test("2 joueurs : un titre au maximum par joueur", () => {
  const titles = computeTitles([
    stats("a", { pitch: 90, rhythm: 95, offsetMs: 800 }),
    stats("b", { pitch: 60, rhythm: 70, offsetMs: 400 }),
  ]);
  expect(titles).toEqual([
    { id: "most_accurate", playerIds: ["a"] },
    { id: "steadiest", playerIds: ["b"] },
  ]);
});

test("3 joueurs : justesse, régularité et retard", () => {
  const titles = computeTitles([
    stats("a", { pitch: 90, rhythm: 80, offsetMs: 100 }),
    stats("b", { pitch: 60, rhythm: 85, offsetMs: 900 }),
    stats("c", { pitch: 10, rhythm: 20, offsetMs: 500 }),
  ]);
  expect(titles).toEqual([
    { id: "most_accurate", playerIds: ["a"] },
    { id: "steadiest", playerIds: ["b"] },
    { id: "latest", playerIds: ["c"] },
  ]);
});

test("N joueurs : chaque titre est décerné une fois, les autres joueurs n'en ont pas", () => {
  const players = ["a", "b", "c", "d", "e", "f"].map((id, index) =>
    stats(id, { pitch: 90 - index, rhythm: 80, offsetMs: id === "d" ? -200 : 600 + index }),
  );
  expect(computeTitles(players)).toEqual([
    { id: "most_accurate", playerIds: ["a"] },
    { id: "steadiest", playerIds: ["b"] },
    { id: "latest", playerIds: ["f"] },
    { id: "earliest", playerIds: ["d"] },
  ]);
});

test("départage une égalité par le score total", () => {
  const tied = [stats("a", { pitch: 80, total: 100 }), stats("b", { pitch: 80, total: 150 })];
  expect(computeTitles(tied)).toEqual([{ id: "most_accurate", playerIds: ["b"] }]);
});

test("n'attribue rien sous les seuils", () => {
  const weak = { pitch: 49, rhythm: 49, offsetMs: 299 };
  expect(computeTitles([stats("a", weak), stats("b", { ...weak, offsetMs: -99 })])).toEqual([]);
});

test("le plus drôle ne reçoit pas de second titre", () => {
  const take = { rhythm: null, offsetMs: null };
  const titles = awardTitles({
    funnyVotes: new Map([["b", "a"]]),
    playerIds: ["a", "b"],
    roundTotals: [{ a: 90, b: 60 }],
    roundTakes: [{ a: { ...take, pitch: 90 }, b: { ...take, pitch: 60 } }],
  });
  expect(titles).toEqual([
    { id: "funniest", playerIds: ["a"] },
    { id: "most_accurate", playerIds: ["b"] },
  ]);
});

test("moyenne les rounds joués et ignore les joueurs partis", () => {
  const take = { rhythm: null, offsetMs: null };
  const titles = awardTitles({
    funnyVotes: new Map(),
    playerIds: ["a", "b"],
    roundTotals: [],
    roundTakes: [
      { a: { ...take, pitch: 100 }, b: { ...take, pitch: 70 }, z: { ...take, pitch: 100 } },
      { a: { ...take, pitch: 20 } },
    ],
  });
  expect(titles).toEqual([{ id: "most_accurate", playerIds: ["b"] }]);
});
