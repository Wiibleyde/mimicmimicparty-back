import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import type { Step } from "./machine-fixtures";
import {
  context,
  imitating,
  leave,
  loaded,
  mode,
  ready,
  revealing,
  run,
  schedule,
  start,
  submit,
  tick,
} from "./machine-fixtures";
import { revealedPlayerId } from "./selectors";
import type { GameEvent } from "./types";

describe("transition", () => {
  test("passe du lobby à la roue du premier round, lancée tout de suite", () => {
    const { state, effects } = run([start]);
    expect(state.phase).toBe("wheel");
    expect(state.round).toMatchObject({
      id: "id-0",
      index: 0,
      soundId: "sound-0",
      rule: "fart",
      scores: {},
      revealOrder: [],
      startAt: 1_000,
      deadline: 1_040,
    });
    expect(effects).toEqual([
      { type: "phase_changed" },
      {
        type: "schedule",
        delayMs: 40,
        event: { type: "timeout", phase: "wheel", stepId: "id-1" },
      },
    ]);
  });

  test("après la roue, charge le même round avec un timer de chargement", () => {
    const { state, effects } = run([start, "tick"]);
    expect(state.phase).toBe("loading");
    expect(state.round).toMatchObject({ id: "id-0", rule: "fart", deadline: 1_050 });
    expect(state.round?.startAt).toBeUndefined();
    expect(effects).toEqual([
      { type: "phase_changed" },
      {
        type: "schedule",
        delayMs: 50,
        event: { type: "timeout", phase: "loading", stepId: "id-2" },
      },
    ]);
  });

  test("démarre l'écoute quand tous les joueurs sont prêts, startAt et deadline fixés", () => {
    const half = run([start, "tick", ready("a")]);
    expect(half.state.phase).toBe("loading");
    expect(half.effects).toEqual([{ type: "ready_progress" }]);

    const { state, effects } = run([ready("b")], context(), half.state);
    expect(state.phase).toBe("listening");
    expect(state.round).toMatchObject({ startAt: 1_010, deadline: 1_110 });
    expect(effects).toEqual([{ type: "phase_changed" }, schedule(state, 110)]);
  });

  test("enchaîne imitation simultanée, un reveal par prise, puis les résultats", () => {
    const { state } = run(imitating);
    expect(state).toMatchObject({ phase: "imitating", round: { deadline: 1_200 } });

    const steps = [
      [submit("a", 120), "imitating", 0, 1_200],
      [submit("b", 80), "reveal", 0, 1_150],
      ["tick", "reveal", 1, 1_110],
      ["tick", "results", 2, 1_300],
    ] as const;
    let current = state;
    for (const [step, phase, revealIndex, deadline] of steps) {
      const next = run([step], context(), current);
      expect(next.state).toMatchObject({ phase, round: { revealIndex, deadline } });
      if (phase !== "imitating")
        expect(next.effects).toContainEqual(schedule(next.state, deadline - 1_000));
      current = next.state;
    }
    expect(current.round?.revealOrder).toEqual(["a", "b"]);
    expect(current.round && revealedPlayerId(current.round)).toBeNull();
  });

  test("attend les autres joueurs tant que tous n'ont pas soumis", () => {
    const half = run([...imitating, submit("a")]);
    expect(half.state.phase).toBe("imitating");
    expect(half.effects).toEqual([]);
    expect(run([submit("a")], context(), half.state).state).toBe(half.state);
  });

  test("termine l'imitation submitGraceMs après la deadline annoncée", () => {
    const listening = run(loaded);
    const { state, effects } = run(["tick"], context(), listening.state);
    expect(state).toMatchObject({ phase: "imitating", round: { deadline: 1_200 } });
    expect(effects).toEqual([{ type: "phase_changed" }, schedule(state, 220)]);
  });

  test("ajoute le compte à rebours à la deadline sans allonger la prise", () => {
    const counted = { ...mode, durations: { ...mode.durations, countdownMs: 3_000 } };
    const loading = run([start, "tick"], context(), initialState(counted));
    const listening = run([ready("a"), ready("b")], context(), loading.state);
    const { state, effects } = run(["tick"], context(), listening.state);
    expect(state).toMatchObject({ phase: "imitating", round: { deadline: 4_200 } });
    expect(effects).toEqual([{ type: "phase_changed" }, schedule(state, 3_220)]);

    const submitted = run([submit("a", 10_000)], context(), state);
    expect(submitted.state.round?.takeDurationsMs.get("a")).toBe(200);
  });

  test("tire l'ordre de reveal au hasard parmi les joueurs qui ont soumis", () => {
    const three: GameEvent = { type: "start", playerIds: ["a", "b", "c"], soundIds: ["s"] };
    const { state } = run(
      [three, "tick", ready("a"), ready("b"), ready("c"), "tick", submit("a"), submit("c"), "tick"],
      context(1_000, () => 0),
    );
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["c", "a"] } });
    expect(state.round && revealedPlayerId(state.round)).toBe("c");
  });

  test("passe directement aux résultats si personne n'a soumis", () => {
    const { state } = run([...imitating, "tick"]);
    expect(state).toMatchObject({ phase: "results", round: { revealOrder: [] } });
  });

  test("durée du reveal = durée de la prise, bornée à la durée d'imitation, + marge", () => {
    const { state, effects } = run([...imitating, submit("a", 10_000), submit("b", -5)]);
    expect(state.round?.takeDurationsMs).toEqual(
      new Map([
        ["a", 200],
        ["b", 0],
      ]),
    );
    expect(effects).toContainEqual(schedule(state, 230));
    const second = run(["tick"], context(), state);
    expect(second.effects).toContainEqual(schedule(second.state, 30));
  });

  test("charge le round suivant puis termine la partie après le dernier round", () => {
    const ctx = context();
    const first = run([...imitating, "tick"], ctx);
    const firstId = first.state.round?.id;
    const wheel = run(["tick"], ctx, first.state);
    expect(wheel.state).toMatchObject({ phase: "wheel", round: { index: 1 } });
    const second = run(["tick"], ctx, wheel.state);
    expect(second.state).toMatchObject({ phase: "loading", round: { index: 1 } });
    expect(second.state.round?.id).not.toBe(firstId);
    expect(second.state.round?.readyIds.size).toBe(0);

    const end = run([ready("a"), ready("b"), "tick", "tick", "tick", "tick"], ctx, second.state);
    expect(end.state.phase).toBe("finished");
    expect(end.state.round?.deadline).toBeUndefined();
  });

  test("revient au lobby avec un état initial quand on rejoue une partie terminée", () => {
    const ctx = context();
    const once = [
      ...imitating,
      "tick",
      "tick",
      "tick",
      ready("a"),
      ready("b"),
      "tick",
      "tick",
      "tick",
      "tick",
    ];
    const finished = run(once as Step[], ctx);
    expect(finished.state.phase).toBe("finished");

    const replayed = transition(finished.state, { type: "play_again" }, ctx);
    expect(replayed).toEqual({ state: initialState(mode), effects: [{ type: "phase_changed" }] });
    expect(run([start], ctx, replayed.state).state).toMatchObject({
      phase: "wheel",
      round: { index: 0, soundId: "sound-0" },
    });
  });

  test("ignore play_again tant que la partie n'est pas terminée", () => {
    for (const steps of [[], [start], imitating, revealing]) {
      const { state } = run(steps);
      expect(transition(state, { type: "play_again" }, context())).toEqual({ state, effects: [] });
    }
  });

  test("ignore un timeout périmé et les événements hors phase", () => {
    const { state } = run([start]);
    const ctx = context();
    const stale: GameEvent[] = [
      { type: "timeout", phase: "listening", stepId: state.round?.stepId ?? "" },
      { type: "timeout", phase: "wheel", stepId: "old" },
      ready("a"),
      submit("a"),
      { type: "next" },
      start,
    ];
    for (const event of stale)
      expect(transition(state, event, ctx)).toEqual({ state, effects: [] });
  });

  test("ignore le timeout d'un reveal remplacé par le suivant", () => {
    const first = run(revealing);
    const staleTimeout = tick(first.state);
    const next = run([leave("a")], context(2_000), first.state);
    expect(next.state).toMatchObject({ phase: "reveal", round: { revealOrder: ["b"] } });
    expect(transition(next.state, staleTimeout, context()).state).toBe(next.state);
  });

  test("next de l'hôte avance d'une étape et périme le timer en cours", () => {
    const next: GameEvent = { type: "next" };
    const first = run(revealing);
    const staleTimeout = tick(first.state);
    const second = run([next], context(), first.state);
    expect(second.state).toMatchObject({ phase: "reveal", round: { revealIndex: 1 } });
    expect(second.effects).toContainEqual(schedule(second.state, 110));
    expect(transition(second.state, staleTimeout, context()).state).toBe(second.state);

    const results = run([next], context(), second.state);
    expect(results.state.phase).toBe("results");
    const wheel = run([next], context(), results.state);
    expect(wheel.state).toMatchObject({ phase: "wheel", round: { index: 1 } });
    expect(transition(wheel.state, next, context())).toEqual({
      state: wheel.state,
      effects: [],
    });
  });

  test("ignore next hors reveal et résultats", () => {
    for (const steps of [[], [start], loaded, imitating]) {
      const { state } = run(steps);
      expect(transition(state, { type: "next" }, context())).toEqual({ state, effects: [] });
    }
  });

  test("joue le nombre de rounds choisi au lancement, sans toucher au mode", () => {
    expect(initialState(mode).rounds).toBe(2);
    const single: GameEvent = { ...start, rounds: 1 };
    const { state } = run([single, "tick", ready("a"), ready("b"), "tick", "tick", "tick", "tick"]);
    expect(state).toMatchObject({ phase: "finished", rounds: 1, mode: { rounds: 2 } });
    const replay = transition(state, { type: "play_again" }, context()).state;
    expect(replay).toMatchObject({ phase: "lobby", rounds: 2 });
  });

  test("ignore tout événement une fois la partie terminée", () => {
    const ctx = context();
    const { state } = run([start, "tick", "tick", "tick", "tick", "tick", "tick", "tick"], ctx);
    expect(state.phase).toBe("finished");
    for (const event of [start, ready("a"), submit("a"), tick(state)]) {
      expect(transition(state, event, ctx)).toEqual({ state, effects: [] });
    }
    expect(transition(state, leave("b"), ctx).state.phase).toBe("finished");
  });

  test("donne à chaque round le son tiré pour son index", () => {
    const { state } = run([...imitating, "tick", "tick"]);
    expect(state.round).toMatchObject({ index: 1, soundId: "sound-1" });
  });

  test("au timeout de chargement, exclut du round les joueurs pas prêts", () => {
    const listening = run([start, "tick", ready("a"), "tick"]);
    expect(listening.state.phase).toBe("listening");
    expect([...(listening.state.round?.skippedIds ?? [])]).toEqual(["b"]);

    const imitatingState = run(["tick"], context(), listening.state).state;
    expect(transition(imitatingState, submit("b"), context()).state).toBe(imitatingState);
    const { state } = run([submit("a")], context(), imitatingState);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["a"] } });
  });

  test("sans aucun joueur prêt au timeout de chargement, passe directement aux résultats", () => {
    const { state, effects } = run([start, "tick", "tick"]);
    expect(state.phase).toBe("results");
    expect(state.round?.skippedIds.size).toBe(2);
    expect(effects).toContainEqual(schedule(state, 300));
  });

  test("le round suivant repart sans joueur exclu", () => {
    const results = run([start, "tick", ready("a"), "tick", "tick", "tick"]);
    expect(results.state.phase).toBe("results");
    expect(results.state.round?.skippedIds.size).toBe(1);
    const next = run(["tick"], context(), results.state);
    expect(next.state.round?.skippedIds.size).toBe(0);
  });
});
