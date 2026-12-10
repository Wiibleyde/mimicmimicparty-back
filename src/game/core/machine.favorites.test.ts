import { describe, expect, test } from "bun:test";
import { favoriteResults } from "./favorites";
import type { Step } from "./machine-fixtures";
import { leave, ready, run, submit } from "./machine-fixtures";
import type { GameEvent } from "./types";

const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b", "c"],
  soundIds: ["sound-0", "sound-1"],
};
const revealing: Step[] = [
  start,
  ready("a"),
  ready("b"),
  ready("c"),
  "tick",
  submit("a"),
  submit("b"),
  submit("c"),
];
const favorite = (playerId: string, targetId: string): GameEvent => ({
  type: "favorite",
  playerId,
  targetId,
});
const favoritesOf = (steps: Step[]) => run(steps).state.round?.favorites;

describe("coup de cœur", () => {
  test("vote pour une prise déjà révélée, et change d'avis", () => {
    expect(favoritesOf([...revealing, favorite("b", "a")])).toEqual(new Map([["b", "a"]]));
    const changed: Step[] = [...revealing, favorite("b", "a"), "tick", "tick", favorite("b", "c")];
    expect(favoritesOf(changed)).toEqual(new Map([["b", "c"]]));
  });

  test("ignore un vote pour soi, pour une prise pas encore révélée ou d'un inconnu", () => {
    const refused = [favorite("a", "a"), favorite("a", "b"), favorite("z", "a")];
    expect(favoritesOf([...revealing, ...refused])).toEqual(new Map());
  });

  test("garde les prises revues après une navigation arrière", () => {
    const back = { type: "reveal_player", playerId: "a" } satisfies GameEvent;
    const steps: Step[] = [...revealing, "tick", back, favorite("a", "b")];
    expect(favoritesOf(steps)).toEqual(new Map([["a", "b"]]));
  });

  test("ferme le vote aux résultats et compte les votes de la manche", () => {
    const votes = [favorite("b", "a"), "tick", favorite("c", "a"), "tick", favorite("a", "c")];
    const { state } = run([...revealing, ...votes, "tick", favorite("b", "c")] as Step[]);
    expect(state.phase).toBe("results");
    expect(state.roundFavorites).toEqual([{ a: 2, c: 1 }]);
    expect(favoriteResults(state)).toEqual({
      roundId: state.round?.id ?? "",
      votes: { a: 2, c: 1 },
      totals: { a: 2, c: 1 },
    });
  });

  test("ne compte pas les votes d'un joueur parti ni pour lui", () => {
    const votes: Step[] = [favorite("b", "a"), favorite("c", "a"), "tick", favorite("a", "b")];
    const { state } = run([...revealing, ...votes, leave("c"), "tick", "tick"]);
    expect(state.roundFavorites).toEqual([{ a: 1, b: 1 }]);
  });

  test("cumule les manches et repart de zéro à la partie suivante", () => {
    const firstRound: Step[] = [...revealing, favorite("b", "a"), "tick", "tick", "tick"];
    const secondRound: Step[] = [
      ready("a"),
      ready("b"),
      ready("c"),
      "tick",
      submit("a"),
      submit("b"),
      submit("c"),
      favorite("c", "a"),
      "tick",
      "tick",
      "tick",
    ];
    const { state } = run([...firstRound, "tick", ...secondRound]);
    expect(state.phase).toBe("results");
    expect(favoriteResults(state)).toMatchObject({ votes: { a: 1 }, totals: { a: 2 } });

    const finished = run(["tick", { type: "play_again" }, start], undefined, state).state;
    expect(finished.roundFavorites).toEqual([]);
  });
});
