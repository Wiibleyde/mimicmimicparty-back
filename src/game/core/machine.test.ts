import { describe, expect, test } from "bun:test";
import {
  type GameEvent,
  type GameMode,
  type GameState,
  initialState,
  revealedPlayerId,
  revealedScore,
  type TransitionContext,
  transition,
  visibleScores,
} from "./machine";

const mode: GameMode = {
  id: "test",
  rounds: 2,
  uniqueSounds: false,
  durations: {
    listeningMs: 100,
    imitatingMs: 200,
    submitGraceMs: 20,
    revealPaddingMs: 30,
    resultsMs: 300,
  },
};

const keepOrder = () => 0.999;

function context(now = 1_000, random = keepOrder): TransitionContext {
  let id = 0;
  return { now, newId: () => `id-${id++}`, loadingTimeoutMs: 50, startDelayMs: 10, random };
}

type Step = GameEvent | "tick";

const tick = (state: GameState): GameEvent => ({
  type: "timeout",
  phase: state.phase,
  stepId: state.round?.stepId ?? "",
});

function run(steps: Step[], ctx = context(), from = initialState(mode)) {
  return steps.reduce<{ state: GameState; effects: unknown[] }>(
    ({ state }, step) => transition(state, step === "tick" ? tick(state) : step, ctx),
    { state: from, effects: [] },
  );
}

const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b"],
  soundIds: ["sound-0", "sound-1"],
};
const ready = (playerId: string): GameEvent => ({ type: "ready", playerId });
const submit = (playerId: string, durationMs = 100, total = 50): GameEvent => ({
  type: "submit",
  playerId,
  durationMs,
  score: { total, pitch: total, rhythm: null },
});
const leave = (playerId: string): GameEvent => ({ type: "player_left", playerId });
const loaded: Step[] = [start, ready("a"), ready("b")];
const imitating: Step[] = [...loaded, "tick"];
const revealing: Step[] = [...imitating, submit("a", 120), submit("b", 80)];
const schedule = (state: GameState, delayMs: number) => ({
  type: "schedule",
  delayMs,
  event: tick(state),
});

describe("transition", () => {
  test("passe du lobby au chargement du premier round avec un timer de chargement", () => {
    const { state, effects } = run([start]);
    expect(state.phase).toBe("loading");
    expect(state.round).toMatchObject({
      id: "id-0",
      index: 0,
      soundId: "sound-0",
      scores: {},
      revealOrder: [],
      deadline: 1_050,
    });
    expect(effects).toEqual([
      { type: "phase_changed" },
      {
        type: "schedule",
        delayMs: 50,
        event: { type: "timeout", phase: "loading", stepId: "id-1" },
      },
    ]);
  });

  test("démarre l'écoute quand tous les joueurs sont prêts, startAt et deadline fixés", () => {
    const half = run([start, ready("a")]);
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

  test("tire l'ordre de reveal au hasard parmi les joueurs qui ont soumis", () => {
    const three: GameEvent = { type: "start", playerIds: ["a", "b", "c"], soundIds: ["s"] };
    const { state } = run(
      [three, ready("a"), ready("b"), ready("c"), "tick", submit("a"), submit("c"), "tick"],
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
    const second = run(["tick"], ctx, first.state);
    expect(second.state).toMatchObject({ phase: "loading", round: { index: 1 } });
    expect(second.state.round?.id).not.toBe(firstId);
    expect(second.state.round?.readyIds.size).toBe(0);

    const end = run([ready("a"), ready("b"), "tick", "tick", "tick"], ctx, second.state);
    expect(end.state.phase).toBe("finished");
    expect(end.state.round?.deadline).toBeUndefined();
  });

  test("revient au lobby avec un état initial quand on rejoue une partie terminée", () => {
    const ctx = context();
    const once = [...imitating, "tick", "tick", ready("a"), ready("b"), "tick", "tick", "tick"];
    const finished = run(once as Step[], ctx);
    expect(finished.state.phase).toBe("finished");

    const replayed = transition(finished.state, { type: "play_again" }, ctx);
    expect(replayed).toEqual({ state: initialState(mode), effects: [{ type: "phase_changed" }] });
    expect(run([start], ctx, replayed.state).state).toMatchObject({
      phase: "loading",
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
      { type: "timeout", phase: "loading", stepId: "old" },
      submit("a"),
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
    const loading = run([next], context(), results.state);
    expect(loading.state).toMatchObject({ phase: "loading", round: { index: 1 } });
    expect(transition(loading.state, next, context())).toEqual({
      state: loading.state,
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
    const { state } = run([single, ready("a"), ready("b"), "tick", "tick", "tick"]);
    expect(state).toMatchObject({ phase: "finished", rounds: 1, mode: { rounds: 2 } });
    const replay = transition(state, { type: "play_again" }, context()).state;
    expect(replay).toMatchObject({ phase: "lobby", rounds: 2 });
  });

  test("le départ du dernier joueur pas prêt démarre l'écoute", () => {
    const { state } = run([start, ready("a"), leave("b")]);
    expect(state.phase).toBe("listening");
    expect(state.playerIds).toEqual(["a"]);
  });

  test("le départ du dernier joueur sans soumission lance les reveals", () => {
    const { state } = run([...imitating, submit("a"), leave("b")]);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["a"] } });
  });

  test("un joueur parti pendant l'imitation n'est pas révélé", () => {
    const { state } = run([...imitating, submit("a"), leave("a"), submit("b")]);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["b"] } });
  });

  test("un départ en lobby, en résultats ou en fin de partie ne change pas de phase", () => {
    const lobby = run([leave("b")]);
    expect(lobby.state.phase).toBe("lobby");

    const results = run([...imitating, "tick"]);
    const afterResults = run([leave("b")], context(), results.state);
    expect(afterResults.state).toMatchObject({ phase: "results", playerIds: ["a"] });
    expect(afterResults.effects).toEqual([]);
  });

  test("ignore tout événement une fois la partie terminée", () => {
    const ctx = context();
    const { state } = run([start, "tick", "tick", "tick", "tick"], ctx);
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
    const listening = run([start, ready("a"), "tick"]);
    expect(listening.state.phase).toBe("listening");
    expect([...(listening.state.round?.skippedIds ?? [])]).toEqual(["b"]);

    const imitatingState = run(["tick"], context(), listening.state).state;
    expect(transition(imitatingState, submit("b"), context()).state).toBe(imitatingState);
    const { state } = run([submit("a")], context(), imitatingState);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["a"] } });
  });

  test("sans aucun joueur prêt au timeout de chargement, passe directement aux résultats", () => {
    const { state, effects } = run([start, "tick"]);
    expect(state.phase).toBe("results");
    expect(state.round?.skippedIds.size).toBe(2);
    expect(effects).toContainEqual(schedule(state, 300));
  });

  test("un joueur exclu qui part est retiré de skippedIds", () => {
    const { state } = run([start, ready("a"), "tick", leave("b")]);
    expect(state.round?.skippedIds.size).toBe(0);
  });

  test("le round suivant repart sans joueur exclu", () => {
    const results = run([start, ready("a"), "tick", "tick", "tick"]);
    expect(results.state.phase).toBe("results");
    expect(results.state.round?.skippedIds.size).toBe(1);
    const next = run(["tick"], context(), results.state);
    expect(next.state.round?.skippedIds.size).toBe(0);
  });

  test("un départ pendant l'écoute ne change pas de phase", () => {
    const { state, effects } = run([...loaded, leave("b")]);
    expect(state).toMatchObject({ phase: "listening", playerIds: ["a"] });
    expect(effects).toEqual([]);
  });

  test("un joueur pas encore révélé qui part est retiré de l'ordre, sans changer de phase", () => {
    const first = run(revealing);
    const { state, effects } = run([leave("b")], context(), first.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["a"], revealIndex: 0, stepId: first.state.round?.stepId },
    });
    expect(effects).toEqual([{ type: "phase_changed" }]);
    expect(run(["tick"], context(), state).state.phase).toBe("results");
  });

  test("le départ du joueur en cours de reveal passe au suivant", () => {
    const first = run(revealing);
    const { state, effects } = run([leave("a")], context(2_000), first.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["b"], revealIndex: 0, deadline: 2_110 },
    });
    expect(effects).toContainEqual(schedule(state, 110));
  });

  test("le départ du dernier joueur en cours de reveal passe aux résultats", () => {
    const { state } = run([...revealing, "tick", leave("b")]);
    expect(state.phase).toBe("results");
  });

  test("garde le score de chaque prise et ne le montre qu'à partir de son reveal", () => {
    const visible: Step[] = [...imitating, submit("a", 120, 70), submit("b", 80, 40)];
    const imitatingState = run([...imitating, submit("a", 120, 70)]).state;
    expect(imitatingState.round?.scores).toEqual({ a: { total: 70, pitch: 70, rhythm: null } });
    expect(visibleScores(imitatingState)).toEqual({});

    expect(revealedScore(imitatingState)).toBeNull();
    const first = run(visible).state;
    expect(visibleScores(first)).toEqual({ a: 70 });
    expect(revealedScore(first)).toEqual({ total: 70, pitch: 70, rhythm: null });
    const second = run(["tick"], context(), first).state;
    expect(visibleScores(second)).toEqual({ a: 70, b: 40 });
    expect(revealedScore(second)).toEqual({ total: 40, pitch: 40, rhythm: null });
    const results = run(["tick"], context(), second).state;
    expect(visibleScores(results)).toEqual({ a: 70, b: 40 });
    expect(revealedScore(results)).toBeNull();
    expect(visibleScores(initialState(mode))).toEqual({});
  });

  test("montre 0 en résultats pour un joueur sans prise", () => {
    const { state } = run([...imitating, submit("a", 100, 70), "tick", "tick"]);
    expect(state.phase).toBe("results");
    expect(visibleScores(state)).toEqual({ a: 70, b: 0 });
  });

  test("ajoute les totaux du round à l'entrée en résultats, jusqu'à la fin de partie", () => {
    const first = run([...revealing, "tick", "tick"]).state;
    expect(first.phase).toBe("results");
    expect(first.roundTotals).toEqual([{ a: 50, b: 50 }]);

    const skipped = run(["tick", "tick"], context(), first).state;
    expect(skipped.phase).toBe("results");
    expect(skipped.roundTotals).toEqual([{ a: 50, b: 50 }, {}]);
    const finished = run(["tick"], context(), skipped).state;
    expect(finished).toMatchObject({ phase: "finished", roundTotals: [{ a: 50, b: 50 }, {}] });
  });

  test("alimente aussi les totaux quand l'hôte passe les reveals avec next", () => {
    const next: GameEvent = { type: "next" };
    const { state } = run([...revealing, next, next]);
    expect(state).toMatchObject({ phase: "results", roundTotals: [{ a: 50, b: 50 }] });
  });

  test("repart sans totaux au lancement d'une partie", () => {
    const from = { ...initialState(mode), roundTotals: [{ a: 10 }] };
    expect(run([start], context(), from).state.roundTotals).toEqual([]);
  });

  test("un joueur déjà révélé qui part reste dans l'ordre de reveal", () => {
    const second = run([...revealing, "tick"]);
    const { state, effects } = run([leave("a")], context(), second.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["a", "b"], revealIndex: 1 },
    });
    expect(effects).toEqual([]);
  });
});
