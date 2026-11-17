import { describe, expect, test } from "bun:test";
import {
  type GameEvent,
  type GameMode,
  type GameState,
  initialState,
  type TransitionContext,
  transition,
} from "./machine";

const mode: GameMode = {
  id: "test",
  rounds: 2,
  uniqueSounds: false,
  durations: { listeningMs: 100, imitatingMs: 200, resultsMs: 300 },
};

function context(now = 1_000): TransitionContext {
  let id = 0;
  return { now, newId: () => `round-${id++}`, loadingTimeoutMs: 50, startDelayMs: 10 };
}

function run(events: GameEvent[], ctx = context()) {
  return events.reduce<{ state: GameState; effects: unknown[] }>(
    ({ state }, event) => transition(state, event, ctx),
    { state: initialState(mode), effects: [] },
  );
}

const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b"],
  soundIds: ["sound-0", "sound-1"],
};
const ready = (playerId: string): GameEvent => ({ type: "ready", playerId });
const loaded = [start, ready("a"), ready("b")];
const timeout = (phase: GameState["phase"], roundId = "round-0"): GameEvent => ({
  type: "timeout",
  phase,
  roundId,
});

describe("transition", () => {
  test("passe du lobby au chargement du premier round avec un timer de chargement", () => {
    const { state, effects } = run([start]);
    expect(state.phase).toBe("loading");
    expect(state.round).toMatchObject({
      id: "round-0",
      index: 0,
      soundId: "sound-0",
      scores: {},
      deadline: 1_050,
    });
    expect(effects).toEqual([
      { type: "phase_changed" },
      { type: "schedule", delayMs: 50, event: timeout("loading") },
    ]);
  });

  test("démarre l'écoute quand tous les joueurs sont prêts, startAt et deadline fixés", () => {
    const half = run([start, { type: "ready", playerId: "a" }]);
    expect(half.state.phase).toBe("loading");
    expect(half.effects).toEqual([{ type: "ready_progress" }]);

    const { state, effects } = transition(half.state, { type: "ready", playerId: "b" }, context());
    expect(state.phase).toBe("listening");
    expect(state.round).toMatchObject({ startAt: 1_010, deadline: 1_110 });
    expect(effects).toEqual([
      { type: "phase_changed" },
      { type: "schedule", delayMs: 110, event: timeout("listening") },
    ]);
  });

  test("enchaîne écoute, imitation et résultats sur les timeouts", () => {
    const listening = run(loaded);
    const imitating = transition(listening.state, timeout("listening"), context());
    expect(imitating.state).toMatchObject({ phase: "imitating", round: { deadline: 1_200 } });
    const results = transition(imitating.state, timeout("imitating"), context());
    expect(results.state).toMatchObject({ phase: "results", round: { deadline: 1_300 } });
    expect(results.effects).toContainEqual({
      type: "schedule",
      delayMs: 300,
      event: timeout("results"),
    });
  });

  test("passe aux résultats dès que tous les joueurs ont soumis", () => {
    const imitating = run([
      start,
      { type: "ready", playerId: "a" },
      { type: "ready", playerId: "b" },
      timeout("listening"),
    ]);
    const half = transition(imitating.state, { type: "submit", playerId: "a" }, context());
    expect(half.state.phase).toBe("imitating");
    expect(half.effects).toEqual([]);
    const { state } = transition(half.state, { type: "submit", playerId: "b" }, context());
    expect(state.phase).toBe("results");
  });

  test("charge le round suivant puis termine la partie après le dernier round", () => {
    const ctx = context();
    const firstResults = run([...loaded, timeout("listening"), timeout("imitating")], ctx);
    const second = transition(firstResults.state, timeout("results"), ctx);
    expect(second.state).toMatchObject({ phase: "loading", round: { id: "round-1", index: 1 } });
    expect(second.state.round?.readyIds.size).toBe(0);

    const events = [
      ready("a"),
      ready("b"),
      timeout("listening", "round-1"),
      timeout("imitating", "round-1"),
      timeout("results", "round-1"),
    ];
    const end = events.reduce((state, event) => transition(state, event, ctx).state, second.state);
    expect(end.phase).toBe("finished");
    expect(end.round?.deadline).toBeUndefined();
  });

  test("ignore un timeout périmé et les événements hors phase", () => {
    const loading = run([start]);
    expect(transition(loading.state, timeout("listening"), context()).state).toBe(loading.state);
    expect(transition(loading.state, timeout("loading", "old"), context()).state).toBe(
      loading.state,
    );
    expect(transition(loading.state, { type: "submit", playerId: "a" }, context()).effects).toEqual(
      [],
    );
    expect(transition(loading.state, start, context()).state).toBe(loading.state);
  });

  test("le départ du dernier joueur pas prêt démarre l'écoute", () => {
    const half = run([start, { type: "ready", playerId: "a" }]);
    const { state } = transition(half.state, { type: "player_left", playerId: "b" }, context());
    expect(state.phase).toBe("listening");
    expect(state.playerIds).toEqual(["a"]);
  });

  test("le départ du dernier joueur sans soumission passe aux résultats", () => {
    const imitating = run([...loaded, timeout("listening"), { type: "submit", playerId: "a" }]);
    const { state } = transition(
      imitating.state,
      { type: "player_left", playerId: "b" },
      context(),
    );
    expect(state.phase).toBe("results");
  });

  test("un départ en lobby, en résultats ou en fin de partie ne change pas de phase", () => {
    const ctx = context();
    const leave: GameEvent = { type: "player_left", playerId: "b" };
    const lobby = transition(initialState(mode), leave, ctx);
    expect(lobby.state.phase).toBe("lobby");

    const results = run([...loaded, timeout("listening"), timeout("imitating")]);
    const afterResults = transition(results.state, leave, ctx);
    expect(afterResults.state).toMatchObject({ phase: "results", playerIds: ["a"] });
    expect(afterResults.effects).toEqual([]);
  });

  test("ignore tout événement une fois la partie terminée", () => {
    const ctx = context();
    const steps = ["loading", "listening", "imitating", "results"] as const;
    let state = run([start], ctx).state;
    for (const roundId of ["round-0", "round-1"]) {
      for (const phase of steps) state = transition(state, timeout(phase, roundId), ctx).state;
    }
    expect(state.phase).toBe("finished");
    const events: GameEvent[] = [
      start,
      { type: "ready", playerId: "a" },
      { type: "submit", playerId: "a" },
      timeout("finished", "round-1"),
    ];
    for (const event of events) {
      expect(transition(state, event, ctx)).toEqual({ state, effects: [] });
    }
    expect(transition(state, { type: "player_left", playerId: "b" }, ctx).state.phase).toBe(
      "finished",
    );
  });

  test("donne à chaque round le son tiré pour son index", () => {
    const { state } = run([
      ...loaded,
      timeout("listening"),
      timeout("imitating"),
      timeout("results"),
    ]);
    expect(state.round).toMatchObject({ index: 1, soundId: "sound-1" });
  });

  test("au timeout de chargement, exclut du round les joueurs pas prêts", () => {
    const listening = run([start, { type: "ready", playerId: "a" }, timeout("loading")]);
    expect(listening.state.phase).toBe("listening");
    expect([...(listening.state.round?.skippedIds ?? [])]).toEqual(["b"]);

    const imitating = transition(listening.state, timeout("listening"), context());
    const skippedSubmit = transition(imitating.state, { type: "submit", playerId: "b" }, context());
    expect(skippedSubmit.state).toBe(imitating.state);
    const { state } = transition(imitating.state, { type: "submit", playerId: "a" }, context());
    expect(state.phase).toBe("results");
  });

  test("sans aucun joueur prêt au timeout de chargement, passe directement aux résultats", () => {
    const { state, effects } = run([start, timeout("loading")]);
    expect(state.phase).toBe("results");
    expect(state.round?.skippedIds.size).toBe(2);
    expect(effects).toContainEqual({ type: "schedule", delayMs: 300, event: timeout("results") });
  });

  test("un joueur exclu qui part est retiré de skippedIds", () => {
    const listening = run([start, ready("a"), timeout("loading")]);
    const { state } = transition(
      listening.state,
      { type: "player_left", playerId: "b" },
      context(),
    );
    expect(state.round?.skippedIds.size).toBe(0);
  });

  test("le round suivant repart sans joueur exclu", () => {
    const ctx = context();
    const results = run(
      [start, ready("a"), timeout("loading"), timeout("listening"), timeout("imitating")],
      ctx,
    );
    expect(results.state.round?.skippedIds.size).toBe(1);
    const next = transition(results.state, timeout("results"), ctx);
    expect(next.state.round?.skippedIds.size).toBe(0);
  });

  test("un départ pendant l'écoute ne change pas de phase", () => {
    const listening = run(loaded);
    const { state, effects } = transition(
      listening.state,
      { type: "player_left", playerId: "b" },
      context(),
    );
    expect(state).toMatchObject({ phase: "listening", playerIds: ["a"] });
    expect(effects).toEqual([]);
  });
});
