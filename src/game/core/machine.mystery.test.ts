import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import { context, leave, mode, ready, run, type Step } from "./machine-fixtures";
import { nextRoundIndex, turnPlayerId } from "./mystery-selectors";
import type { GameEvent, GameMode, GameState } from "./types";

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
const mystery = initialState(mysteryMode);
const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b", "c"],
  soundIds: ["s0", "s1", "s2"],
  rounds: 3,
  mystery: {
    order: ["a", "b", "c"],
    choices: [
      ["d1", "s0", "d2"],
      ["s1", "d1", "d2"],
      ["d2", "d1", "s2"],
    ],
  },
};
const submit = (playerId: string, hasAudio = true): GameEvent => ({
  type: "submit",
  playerId,
  durationMs: 150,
  score: { total: 70, pitch: 70, rhythm: null },
  hasAudio,
});
const guess = (playerId: string, choice: number): GameEvent => ({
  type: "guess",
  playerId,
  choice,
});

const play = (steps: Step[], from = mystery) => run(steps, context(), from);
const imitating: Step[] = [start, "tick", ready("a"), "tick"];
const guessing: Step[] = [...imitating, submit("a")];

describe("transition en mode Son mystère", () => {
  test("donne le premier round au premier imitateur, avec ses choix", () => {
    const { state } = play([start]);
    expect(state.phase).toBe("wheel");
    expect(state.round?.mystery).toEqual({
      imitatorId: "a",
      choices: ["d1", "s0", "d2"],
      guesses: new Map(),
    });
    expect(turnPlayerId(state)).toBeNull();
  });

  test("n'attend que l'imitateur au chargement", () => {
    const loading = play([start, "tick", ready("b"), ready("c")]);
    expect(loading.state.phase).toBe("loading");
    expect(turnPlayerId(loading.state)).toBe("a");

    const listening = play([start, "tick", ready("a")]);
    expect(listening.state.phase).toBe("listening");
  });

  test("ouvre la devinette quand l'imitateur a soumis une prise stockée", () => {
    const refused = play([...imitating, submit("b")]);
    expect(refused.state.phase).toBe("imitating");

    const { state, effects } = play(guessing);
    expect(state.phase).toBe("guessing");
    expect(state.round).toMatchObject({ startAt: 1_000, deadline: 2_000 });
    expect(effects).toContainEqual({
      type: "schedule",
      delayMs: 1_000,
      event: { type: "timeout", phase: "guessing", stepId: state.round?.stepId },
    });
  });

  test("termine le round sans points si l'imitation n'a pas d'audio ou n'arrive pas", () => {
    for (const steps of [
      [...imitating, submit("a", false)],
      [...imitating, "tick"],
    ] as Step[][]) {
      const { state } = play(steps);
      expect(state.phase).toBe("results");
      expect(state.roundTotals).toEqual([{ a: 0, b: 0, c: 0 }]);
    }
  });

  test("garde une seule réponse par devineur et passe aux résultats quand tous ont répondu", () => {
    const once = play([...guessing, guess("b", 1), guess("b", 0), guess("a", 1)]);
    expect(once.state.phase).toBe("guessing");
    expect(once.state.round?.mystery?.guesses).toEqual(new Map([["b", { choice: 1, at: 1_000 }]]));
    expect(once.effects).toEqual([]);

    const { state } = play([...guessing, guess("b", 1), guess("c", 0)]);
    expect(state.phase).toBe("results");
    expect(state.roundTotals).toEqual([{ a: 45, b: 100, c: 0 }]);
  });

  test("donne moins de points à une bonne réponse tardive", () => {
    const opened = play(guessing).state;
    const late = transition(opened, guess("b", 1), context(1_500)).state;
    const { state } = transition(late, guess("c", 1), context(2_000));
    expect(state.roundTotals).toEqual([{ a: 90, b: 75, c: 50 }]);
  });

  test("applique la règle de la roue aux points du round", () => {
    const steps = [...guessing, guess("b", 1), guess("c", 0)];
    const ruled = run(
      steps,
      context(1_000, () => 0.2),
      mystery,
    ).state;
    expect(ruled.round?.rule).toBe("double");
    expect(ruled.roundTotals).toEqual([{ a: 90, b: 200, c: 0 }]);
  });

  test("passe aux résultats si l'imitateur part pendant son tour", () => {
    const { state } = play([...imitating, leave("a")]);
    expect(state.phase).toBe("results");
    expect(state.playerIds).toEqual(["b", "c"]);
  });

  test("passe aux résultats sans chargement si l'imitateur part pendant la roue", () => {
    const { state } = play([start, leave("a")]);
    expect(state.phase).toBe("results");
    expect(play([start, leave("b")]).state.phase).toBe("wheel");
  });

  test("n'ouvre pas la devinette quand tous les devineurs sont partis", () => {
    const { state } = play([...imitating, leave("b"), leave("c"), submit("a")]);
    expect(state.phase).toBe("results");
    expect(state.roundTotals).toEqual([{ a: 0 }]);
  });

  test("passe aux résultats quand le dernier devineur sans réponse part", () => {
    const { state } = play([...guessing, guess("b", 1), leave("c")]);
    expect(state.phase).toBe("results");
    expect(state.roundTotals).toEqual([{ a: 90, b: 100 }]);
  });

  test("saute le round d'un imitateur parti", () => {
    const { state } = play([...guessing, "tick", leave("b"), "tick"]);
    expect(state.phase).toBe("wheel");
    expect(state.round).toMatchObject({ index: 2, soundId: "s2" });
    expect(state.round?.mystery?.imitatorId).toBe("c");
  });

  test("ne propose plus de round quand tous les imitateurs restants ont joué", () => {
    const state: GameState = { ...play([start]).state, playerIds: ["a", "b"] };
    expect(nextRoundIndex(state, 1)).toBe(1);
    expect(nextRoundIndex(state, 2)).toBeNull();
  });
});
