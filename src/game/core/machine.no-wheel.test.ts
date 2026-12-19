import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import { context, mode, ready, run, start, submit, tick } from "./machine-fixtures";
import { revealedTotal } from "./selectors";
import type { GameEvent, GameMode, GameState } from "./types";

const DOUBLE = 0.2;
const noWheel = { ...start, wheel: false } satisfies GameEvent;
const ctx = () => context(1_000, () => DOUBLE);

function untilNextRound(from: GameState, index: number): GameState {
  const c = ctx();
  let state = from;
  for (let guard = 0; guard < 60; guard++) {
    if (state.round?.index === index && state.phase === "loading") return state;
    const event: GameEvent =
      state.phase === "loading" && state.round?.readyIds.size === 0
        ? ready(state.playerIds[0] ?? "")
        : tick(state);
    state = transition(state, event, c).state;
  }
  throw new Error(`round ${index} jamais atteint`);
}

describe("partie sans la roue", () => {
  test("classique : la manche s'ouvre sur loading sans règle, la deuxième aussi, score intact", () => {
    const first = run([noWheel], ctx()).state;
    expect(first).toMatchObject({
      phase: "loading",
      wheel: false,
      round: { index: 0, rule: null },
    });

    const second = untilNextRound(first, 1);
    expect(second.round?.rule).toBeNull();

    const { state } = run(
      [ready("a"), ready("b"), "tick", submit("a", 100, 40), "tick"],
      ctx(),
      first,
    );
    expect(state.phase).toBe("reveal");
    expect(revealedTotal(state)).toBe(40);
  });

  test("la roue reste le défaut du cœur", () => {
    expect(initialState(mode).wheel).toBe(true);
    expect(run([start]).state).toMatchObject({
      phase: "wheel",
      round: { rule: expect.any(String) },
    });
  });

  test("téléphone sans fil : loading sans règle, chaîne tirée, deuxième manche aussi", () => {
    const telephone = initialState({ ...mode, id: "telephone", minPlayers: 3 });
    const event: GameEvent = { ...noWheel, playerIds: ["a", "b", "c"], rounds: 2 };
    const first = run([event], ctx(), telephone).state;
    expect(first).toMatchObject({ phase: "loading", round: { index: 0, rule: null } });
    expect([...(first.round?.chain?.order ?? [])].sort()).toEqual(["a", "b", "c"]);
    let state = first;
    const c = ctx();
    for (let guard = 0; guard < 30 && state.round?.chain?.activeIndex !== 1; guard++) {
      state = transition(state, tick(state), c).state;
    }
    expect(state.round?.chain?.activeIndex).toBe(1);
    expect(state.round?.rule).toBeNull();
  });

  test("son mystère : loading sans règle, deuxième manche aussi, points non modifiés", () => {
    const mysteryMode: GameMode = {
      ...mode,
      id: "mystery",
      minPlayers: 3,
      mystery: {
        guessingMs: 1_000,
        choiceCount: 3,
        guesserMaxPoints: 100,
        guesserMinPoints: 50,
        imitatorMaxPoints: 90,
      },
    };
    const event: GameEvent = {
      ...noWheel,
      playerIds: ["a", "b", "c"],
      soundIds: ["s0", "s1"],
      rounds: 2,
      mystery: {
        order: ["a", "b"],
        choices: [
          ["d1", "s0", "d2"],
          ["s1", "d1", "d2"],
        ],
      },
    };
    const first = run([event], ctx(), initialState(mysteryMode)).state;
    expect(first).toMatchObject({ phase: "loading", round: { index: 0, rule: null } });
    const imitating = run([ready("a"), "tick"], ctx(), first).state;
    expect(imitating.phase).toBe("imitating");
    const guessing = run(
      [
        {
          type: "submit",
          playerId: "a",
          durationMs: 150,
          score: { total: 70, pitch: 70, rhythm: null },
        },
      ],
      ctx(),
      imitating,
    ).state;
    const scored = run(
      [
        { type: "guess", playerId: "b", choice: 1 },
        { type: "guess", playerId: "c", choice: 1 },
      ],
      ctx(),
      guessing,
    ).state;
    expect(scored.roundTotals[0]?.b).toBeLessThanOrEqual(100);
    expect(untilNextRound(scored, 1).round?.rule).toBeNull();
  });
});
