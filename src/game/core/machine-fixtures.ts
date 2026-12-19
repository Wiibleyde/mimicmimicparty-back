import { initialState, transition } from "./machine";
import type { GameEvent, GameMode, GameState, TransitionContext } from "./types";

export const mode: GameMode = {
  id: "classic",
  rounds: 2,
  minPlayers: 1,
  uniqueSounds: false,
  durations: {
    wheelMs: 40,
    listeningMs: 100,
    countdownMs: 0,
    imitatingMs: 200,
    submitGraceMs: 20,
    revealPaddingMs: 30,
    takeListeningPaddingMs: 5,
    resultsMs: 300,
    funnyVoteMs: 150,
  },
};

const keepOrder = () => 0.999;

export function context(now = 1_000, random = keepOrder): TransitionContext {
  let id = 0;
  return { now, newId: () => `id-${id++}`, loadingTimeoutMs: 50, startDelayMs: 10, random };
}

export type Step = GameEvent | "tick";

export const tick = (state: GameState): GameEvent => ({
  type: "timeout",
  phase: state.phase,
  stepId: state.round?.stepId ?? "",
});

export function run(steps: Step[], ctx = context(), from = initialState(mode)) {
  return steps.reduce<{ state: GameState; effects: unknown[] }>(
    ({ state }, step) => transition(state, step === "tick" ? tick(state) : step, ctx),
    { state: from, effects: [] },
  );
}

export const start = {
  type: "start",
  playerIds: ["a", "b"],
  soundIds: ["sound-0", "sound-1"],
} satisfies GameEvent;
export const ready = (playerId: string): GameEvent => ({ type: "ready", playerId });
export const submit = (playerId: string, durationMs = 100, total = 50): GameEvent => ({
  type: "submit",
  playerId,
  durationMs,
  score: { total, pitch: total, rhythm: null },
});
export const leave = (playerId: string): GameEvent => ({ type: "player_left", playerId });
export const loaded: Step[] = [start, "tick", ready("a"), ready("b")];
export const imitating: Step[] = [...loaded, "tick"];
export const revealing: Step[] = [...imitating, submit("a", 120), submit("b", 80)];
export const schedule = (state: GameState, delayMs: number) => ({
  type: "schedule",
  delayMs,
  event: tick(state),
});
