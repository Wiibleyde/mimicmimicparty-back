import { describe, expect, test } from "bun:test";
import { computeLeaderboard } from "./leaderboard";

describe("computeLeaderboard", () => {
  test("cumule les totaux des rounds, trié par total décroissant", () => {
    expect(
      computeLeaderboard(
        [
          { a: 10, b: 30 },
          { a: 50, b: 20 },
        ],
        ["a", "b"],
      ),
    ).toEqual([
      { playerId: "a", total: 60, bestRound: 50, rank: 1 },
      { playerId: "b", total: 50, bestRound: 30, rank: 2 },
    ]);
  });

  test("départage les totaux égaux par le meilleur score de round", () => {
    const entries = computeLeaderboard(
      [
        { a: 30, b: 10 },
        { a: 30, b: 50 },
      ],
      ["a", "b"],
    );
    expect(entries.map(({ playerId, rank }) => [playerId, rank])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
  });

  test("égalité parfaite : même rang, rang suivant sauté, ordre d'entrée conservé", () => {
    const entries = computeLeaderboard(
      [
        { a: 20, b: 40, c: 40, d: 10 },
        { a: 20, b: 0, c: 0, d: 10 },
      ],
      ["d", "c", "a", "b"],
    );
    expect(entries.map(({ playerId, rank }) => [playerId, rank])).toEqual([
      ["c", 1],
      ["b", 1],
      ["a", 3],
      ["d", 4],
    ]);
  });

  test("un joueur sans score compte 0 et un score hors liste est ignoré", () => {
    expect(computeLeaderboard([{ a: 10, x: 99 }], ["a", "b"])).toEqual([
      { playerId: "a", total: 10, bestRound: 10, rank: 1 },
      { playerId: "b", total: 0, bestRound: 0, rank: 2 },
    ]);
  });

  test("aucun round joué : tout le monde à 0 et premier ex aequo", () => {
    expect(computeLeaderboard([], ["a", "b"])).toEqual([
      { playerId: "a", total: 0, bestRound: 0, rank: 1 },
      { playerId: "b", total: 0, bestRound: 0, rank: 1 },
    ]);
  });

  test("aucun joueur : classement vide", () => {
    expect(computeLeaderboard([{ a: 10 }], [])).toEqual([]);
  });
});
