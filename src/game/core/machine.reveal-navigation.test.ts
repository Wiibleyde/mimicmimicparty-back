import { describe, expect, test } from "bun:test";
import { transition } from "./machine";
import type { Step } from "./machine-fixtures";
import { context, leave, ready, run, schedule, submit } from "./machine-fixtures";
import { revealedPlayerId, visibleScores } from "./selectors";
import type { GameEvent } from "./types";

const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b", "c"],
  soundIds: ["sound-0", "sound-1"],
};
const revealing: Step[] = [
  start,
  "tick",
  ready("a"),
  ready("b"),
  ready("c"),
  "tick",
  submit("a", 120, 70),
  submit("b", 80, 40),
  submit("c", 60, 20),
];
const goTo = (playerId: string): GameEvent => ({ type: "reveal_player", playerId });

describe("navigation dans le reveal", () => {
  test("revenir sur un joueur rejoue sa prise sans masquer les scores déjà révélés", () => {
    const last = run([...revealing, "tick", "tick"]).state;
    expect(last.round).toMatchObject({ revealOrder: ["a", "b", "c"], revealIndex: 2 });

    const back = run([goTo("a")], context(2_000), last);
    expect(back.state.phase).toBe("reveal");
    expect(back.state.round).toMatchObject({ revealIndex: 0, maxRevealIndex: 2, deadline: 2_150 });
    expect(back.effects).toContainEqual(schedule(back.state, 150));
    expect(back.state.round && revealedPlayerId(back.state.round)).toBe("a");
    expect(visibleScores(back.state)).toEqual({ a: 70, b: 40, c: 20 });
  });

  test("avance depuis un joueur rejoué vers le suivant sans reculer le maximum", () => {
    const last = run([...revealing, "tick", "tick", goTo("a")]).state;
    const next = run(["tick"], context(), last).state;
    expect(next.round).toMatchObject({ revealIndex: 1, maxRevealIndex: 2 });
    expect(visibleScores(next)).toEqual({ a: 70, b: 40, c: 20 });
  });

  test("révèle le prochain joueur mais refuse de sauter au-delà", () => {
    const first = run(revealing).state;
    expect(first.round).toMatchObject({ revealIndex: 0, maxRevealIndex: 0 });
    for (const event of [goTo("c"), goTo("inconnu")]) {
      expect(transition(first, event, context())).toEqual({ state: first, effects: [] });
    }
    const second = run([goTo("b")], context(), first).state;
    expect(second.round).toMatchObject({ revealIndex: 1, maxRevealIndex: 1 });
    expect(visibleScores(second)).toEqual({ a: 70, b: 40 });
  });

  test("ignore reveal_player hors reveal", () => {
    const results = run([...revealing, "tick", "tick", "tick"]).state;
    expect(results.phase).toBe("results");
    expect(transition(results, goTo("a"), context())).toEqual({ state: results, effects: [] });
  });

  test("départ du joueur rejoué : passe au suivant et garde les autres scores visibles", () => {
    const replaying = run([...revealing, "tick", "tick", goTo("a")]).state;
    const { state } = run([leave("a")], context(), replaying);
    expect(state.round).toMatchObject({
      revealOrder: ["b", "c"],
      revealIndex: 0,
      maxRevealIndex: 1,
    });
    expect(visibleScores(state)).toEqual({ b: 40, c: 20 });
  });

  test("départ d'un joueur déjà révélé pendant un replay : il reste dans l'ordre", () => {
    const replaying = run([...revealing, "tick", "tick", goTo("a")]).state;
    const { state } = run([leave("b")], context(), replaying);
    expect(state.round).toMatchObject({
      revealOrder: ["a", "b", "c"],
      revealIndex: 0,
      maxRevealIndex: 2,
    });
    expect(transition(state, goTo("b"), context())).toEqual({ state, effects: [] });
    const next = run([{ type: "next" }], context(), state).state;
    expect(next.round).toMatchObject({ revealIndex: 2, maxRevealIndex: 2 });
    expect(next.round && revealedPlayerId(next.round)).toBe("c");
  });
});
