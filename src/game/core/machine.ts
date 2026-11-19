import type { TakeScore } from "../scoring/take";
import type { RoundTotals } from "./leaderboard";

export type Phase =
  | "lobby"
  | "loading"
  | "listening"
  | "imitating"
  | "reveal"
  | "results"
  | "finished";

export type GameMode = {
  id: string;
  rounds: number;
  uniqueSounds: boolean;
  durations: {
    listeningMs: number;
    imitatingMs: number;
    submitGraceMs: number;
    revealPaddingMs: number;
    resultsMs: number;
  };
};

export type GameRound = {
  id: string;
  index: number;
  soundId: string | null;
  readyIds: ReadonlySet<string>;
  takeDurationsMs: ReadonlyMap<string, number>;
  skippedIds: ReadonlySet<string>;
  revealOrder: readonly string[];
  revealIndex: number;
  stepId?: string;
  startAt?: number;
  deadline?: number;
  scores: Readonly<Record<string, TakeScore>>;
};

export type GameState = {
  phase: Phase;
  mode: GameMode;
  rounds: number;
  playerIds: readonly string[];
  soundIds: readonly string[];
  roundTotals: readonly RoundTotals[];
  round?: GameRound;
};

export type GameEvent =
  | { type: "start"; playerIds: string[]; soundIds: string[]; rounds?: number }
  | { type: "ready"; playerId: string }
  | { type: "submit"; playerId: string; durationMs: number; score: TakeScore }
  | { type: "player_left"; playerId: string }
  | { type: "play_again" }
  | { type: "next" }
  | { type: "timeout"; phase: Phase; stepId: string };

export type Effect =
  | { type: "phase_changed" }
  | { type: "ready_progress" }
  | { type: "schedule"; delayMs: number; event: GameEvent };

export type TransitionContext = {
  now: number;
  newId: () => string;
  loadingTimeoutMs: number;
  startDelayMs: number;
  random: () => number;
};

export type Transition = { state: GameState; effects: Effect[] };

export function initialState(mode: GameMode): GameState {
  return {
    phase: "lobby",
    mode,
    rounds: mode.rounds,
    playerIds: [],
    soundIds: [],
    roundTotals: [],
  };
}

function unchanged(state: GameState): Transition {
  return { state, effects: [] };
}

function enter(
  state: GameState,
  phase: Phase,
  round: GameRound,
  ctx: TransitionContext,
  delayMs?: number,
): Transition {
  if (delayMs === undefined) {
    const next = { ...round, stepId: undefined };
    return { state: { ...state, phase, round: next }, effects: [{ type: "phase_changed" }] };
  }
  const stepId = ctx.newId();
  return {
    state: { ...state, phase, round: { ...round, stepId } },
    effects: [
      { type: "phase_changed" },
      { type: "schedule", delayMs, event: { type: "timeout", phase, stepId } },
    ],
  };
}

function load(state: GameState, index: number, ctx: TransitionContext): Transition {
  const round: GameRound = {
    id: ctx.newId(),
    index,
    soundId: state.soundIds[index] ?? null,
    readyIds: new Set(),
    takeDurationsMs: new Map(),
    skippedIds: new Set(),
    revealOrder: [],
    revealIndex: 0,
    scores: {},
    deadline: ctx.now + ctx.loadingTimeoutMs,
  };
  return enter(state, "loading", round, ctx, ctx.loadingTimeoutMs);
}

function listen(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const startAt = ctx.now + ctx.startDelayMs;
  const deadline = startAt + state.mode.durations.listeningMs;
  return enter(state, "listening", { ...round, startAt, deadline }, ctx, deadline - ctx.now);
}

function imitate(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const { imitatingMs, submitGraceMs } = state.mode.durations;
  const deadline = ctx.now + imitatingMs;
  return enter(state, "imitating", { ...round, deadline }, ctx, imitatingMs + submitGraceMs);
}

function results(state: GameState, round: GameRound, ctx: TransitionContext) {
  const totals = Object.fromEntries(Object.entries(round.scores).map(([id, s]) => [id, s.total]));
  const { resultsMs } = state.mode.durations;
  const next = { ...state, roundTotals: [...state.roundTotals, totals] };
  return enter(next, "results", { ...round, deadline: ctx.now + resultsMs }, ctx, resultsMs);
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j] as T, shuffled[i] as T];
  }
  return shuffled;
}

export const revealedPlayerId = (round: GameRound): string | null =>
  round.revealOrder[round.revealIndex] ?? null;

export function revealedScore({ phase, round }: GameState): TakeScore | null {
  const playerId = phase === "reveal" && round ? revealedPlayerId(round) : null;
  return (playerId && round?.scores[playerId]) || null;
}

export function visibleScores({ phase, round, playerIds }: GameState): Record<string, number> {
  if (!round) return {};
  const visibleIds =
    phase === "reveal"
      ? round.revealOrder.slice(0, round.revealIndex + 1)
      : phase === "results" || phase === "finished"
        ? playerIds
        : [];
  return Object.fromEntries(visibleIds.map((id) => [id, round.scores[id]?.total ?? 0]));
}

function reveal(state: GameState, round: GameRound, revealIndex: number, ctx: TransitionContext) {
  const next = { ...round, revealIndex };
  const playerId = revealedPlayerId(next);
  if (playerId === null) return results(state, next, ctx);
  const durationMs =
    (round.takeDurationsMs.get(playerId) ?? 0) + state.mode.durations.revealPaddingMs;
  return enter(state, "reveal", { ...next, deadline: ctx.now + durationMs }, ctx, durationMs);
}

function startReveals(state: GameState, round: GameRound, ctx: TransitionContext) {
  const submitted = state.playerIds.filter((id) => round.takeDurationsMs.has(id));
  return reveal(state, { ...round, revealOrder: shuffle(submitted, ctx.random) }, 0, ctx);
}

const allIn = (ids: ReadonlySet<string>, playerIds: readonly string[]) =>
  playerIds.every((id) => ids.has(id));

const allSubmitted = (round: GameRound, playerIds: readonly string[]) =>
  playerIds.every((id) => round.skippedIds.has(id) || round.takeDurationsMs.has(id));

function onTimeout(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  switch (state.phase) {
    case "loading": {
      const skippedIds = new Set(state.playerIds.filter((id) => !round.readyIds.has(id)));
      const next = { ...round, skippedIds };
      if (skippedIds.size === state.playerIds.length) return results(state, next, ctx);
      return listen(state, next, ctx);
    }
    case "listening":
      return imitate(state, round, ctx);
    case "imitating":
      return startReveals(state, round, ctx);
    case "reveal":
      return reveal(state, round, round.revealIndex + 1, ctx);
    case "results":
      if (round.index + 1 < state.rounds) return load(state, round.index + 1, ctx);
      return enter(state, "finished", { ...round, deadline: undefined }, ctx);
    default:
      return unchanged(state);
  }
}

function onPlayerLeft(state: GameState, playerId: string, ctx: TransitionContext): Transition {
  const playerIds = state.playerIds.filter((id) => id !== playerId);
  const left = { ...state, playerIds };
  if (!state.round) return unchanged(left);
  const skippedIds = new Set([...state.round.skippedIds].filter((id) => id !== playerId));
  const round = { ...state.round, skippedIds };
  if (state.phase === "loading") {
    const readyIds = new Set([...round.readyIds].filter((id) => id !== playerId));
    const next = { ...round, readyIds };
    if (allIn(readyIds, playerIds)) return listen(left, next, ctx);
    return { state: { ...left, round: next }, effects: [{ type: "ready_progress" }] };
  }
  if (state.phase === "imitating" && allSubmitted(round, playerIds)) {
    return startReveals(left, round, ctx);
  }
  const position = round.revealOrder.indexOf(playerId);
  if (state.phase === "reveal" && position >= round.revealIndex) {
    const next = { ...round, revealOrder: round.revealOrder.filter((id) => id !== playerId) };
    if (position === round.revealIndex) return reveal(left, next, round.revealIndex, ctx);
    return { state: { ...left, round: next }, effects: [{ type: "phase_changed" }] };
  }
  return unchanged({ ...left, round });
}

export function transition(state: GameState, event: GameEvent, ctx: TransitionContext): Transition {
  const { round } = state;
  switch (event.type) {
    case "start": {
      if (state.phase !== "lobby") return unchanged(state);
      const { playerIds, soundIds, rounds = state.mode.rounds } = event;
      return load({ ...state, playerIds, soundIds, rounds, roundTotals: [] }, 0, ctx);
    }

    case "ready": {
      if (state.phase !== "loading" || !round || round.readyIds.has(event.playerId)) {
        return unchanged(state);
      }
      const next = { ...round, readyIds: new Set([...round.readyIds, event.playerId]) };
      if (allIn(next.readyIds, state.playerIds)) return listen(state, next, ctx);
      return { state: { ...state, round: next }, effects: [{ type: "ready_progress" }] };
    }

    case "submit": {
      if (
        state.phase !== "imitating" ||
        !round ||
        round.takeDurationsMs.has(event.playerId) ||
        round.skippedIds.has(event.playerId)
      ) {
        return unchanged(state);
      }
      const { imitatingMs } = state.mode.durations;
      const durationMs = Math.min(Math.max(0, event.durationMs), imitatingMs);
      const takeDurationsMs = new Map(round.takeDurationsMs).set(event.playerId, durationMs);
      const scores = { ...round.scores, [event.playerId]: event.score };
      const next = { ...round, takeDurationsMs, scores };
      if (allSubmitted(next, state.playerIds)) return startReveals(state, next, ctx);
      return unchanged({ ...state, round: next });
    }

    case "player_left":
      return onPlayerLeft(state, event.playerId, ctx);

    case "play_again":
      if (state.phase !== "finished") return unchanged(state);
      return { state: initialState(state.mode), effects: [{ type: "phase_changed" }] };

    case "next":
      if (!round || (state.phase !== "reveal" && state.phase !== "results")) {
        return unchanged(state);
      }
      return onTimeout(state, round, ctx);

    case "timeout":
      if (!round || event.phase !== state.phase || event.stepId !== round.stepId) {
        return unchanged(state);
      }
      return onTimeout(state, round, ctx);
  }
}
