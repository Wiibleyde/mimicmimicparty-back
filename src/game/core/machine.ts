export type Phase = "lobby" | "loading" | "listening" | "imitating" | "results" | "finished";

export type GameMode = {
  id: string;
  rounds: number;
  uniqueSounds: boolean;
  durations: { listeningMs: number; imitatingMs: number; resultsMs: number };
};

export type GameRound = {
  id: string;
  index: number;
  soundId: string | null;
  readyIds: ReadonlySet<string>;
  submittedIds: ReadonlySet<string>;
  skippedIds: ReadonlySet<string>;
  startAt?: number;
  deadline?: number;
  scores: Readonly<Record<string, number>>;
};

export type GameState = {
  phase: Phase;
  mode: GameMode;
  playerIds: readonly string[];
  soundIds: readonly string[];
  round?: GameRound;
};

export type GameEvent =
  | { type: "start"; playerIds: string[]; soundIds: string[] }
  | { type: "ready"; playerId: string }
  | { type: "submit"; playerId: string }
  | { type: "player_left"; playerId: string }
  | { type: "timeout"; phase: Phase; roundId: string };

export type Effect =
  | { type: "phase_changed" }
  | { type: "ready_progress" }
  | { type: "schedule"; delayMs: number; event: GameEvent };

export type TransitionContext = {
  now: number;
  newId: () => string;
  loadingTimeoutMs: number;
  startDelayMs: number;
};

export type Transition = { state: GameState; effects: Effect[] };

export function initialState(mode: GameMode): GameState {
  return { phase: "lobby", mode, playerIds: [], soundIds: [] };
}

function unchanged(state: GameState): Transition {
  return { state, effects: [] };
}

function enter(state: GameState, phase: Phase, round: GameRound, delayMs?: number): Transition {
  const effects: Effect[] = [{ type: "phase_changed" }];
  if (delayMs !== undefined) {
    effects.push({
      type: "schedule",
      delayMs,
      event: { type: "timeout", phase, roundId: round.id },
    });
  }
  return { state: { ...state, phase, round }, effects };
}

function load(state: GameState, index: number, ctx: TransitionContext): Transition {
  const round: GameRound = {
    id: ctx.newId(),
    index,
    soundId: state.soundIds[index] ?? null,
    readyIds: new Set(),
    submittedIds: new Set(),
    skippedIds: new Set(),
    scores: {},
    deadline: ctx.now + ctx.loadingTimeoutMs,
  };
  return enter(state, "loading", round, ctx.loadingTimeoutMs);
}

function listen(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const startAt = ctx.now + ctx.startDelayMs;
  const deadline = startAt + state.mode.durations.listeningMs;
  return enter(state, "listening", { ...round, startAt, deadline }, deadline - ctx.now);
}

function timed(state: GameState, phase: Phase, round: GameRound, ctx: TransitionContext) {
  const durationMs =
    phase === "imitating" ? state.mode.durations.imitatingMs : state.mode.durations.resultsMs;
  return enter(state, phase, { ...round, deadline: ctx.now + durationMs }, durationMs);
}

const allIn = (ids: ReadonlySet<string>, playerIds: readonly string[]) =>
  playerIds.every((id) => ids.has(id));

const allSubmitted = (round: GameRound, playerIds: readonly string[]) =>
  playerIds.every((id) => round.skippedIds.has(id) || round.submittedIds.has(id));

function onTimeout(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  switch (state.phase) {
    case "loading": {
      const skippedIds = new Set(state.playerIds.filter((id) => !round.readyIds.has(id)));
      const next = { ...round, skippedIds };
      if (skippedIds.size === state.playerIds.length) return timed(state, "results", next, ctx);
      return listen(state, next, ctx);
    }
    case "listening":
      return timed(state, "imitating", round, ctx);
    case "imitating":
      return timed(state, "results", round, ctx);
    case "results":
      if (round.index + 1 < state.mode.rounds) return load(state, round.index + 1, ctx);
      return enter(state, "finished", { ...round, deadline: undefined });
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
    return timed(left, "results", round, ctx);
  }
  return unchanged({ ...left, round });
}

export function transition(state: GameState, event: GameEvent, ctx: TransitionContext): Transition {
  const { round } = state;
  switch (event.type) {
    case "start": {
      if (state.phase !== "lobby") return unchanged(state);
      const { playerIds, soundIds } = event;
      return load({ ...state, playerIds, soundIds }, 0, ctx);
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
        round.submittedIds.has(event.playerId) ||
        round.skippedIds.has(event.playerId)
      ) {
        return unchanged(state);
      }
      const next = { ...round, submittedIds: new Set([...round.submittedIds, event.playerId]) };
      if (allSubmitted(next, state.playerIds)) return timed(state, "results", next, ctx);
      return unchanged({ ...state, round: next });
    }

    case "player_left":
      return onPlayerLeft(state, event.playerId, ctx);

    case "timeout":
      if (!round || event.phase !== state.phase || event.roundId !== round.id) {
        return unchanged(state);
      }
      return onTimeout(state, round, ctx);
  }
}
