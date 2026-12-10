import { canFavorite } from "./favorites";
import {
  enter,
  imitate,
  listen,
  load,
  results,
  reveal,
  spin,
  startReveals,
  unchanged,
} from "./round-steps";
import { reachableRevealIndex } from "./selectors";
import type {
  GameEvent,
  GameMode,
  GameRound,
  GameState,
  Transition,
  TransitionContext,
} from "./types";

export function initialState(mode: GameMode): GameState {
  return {
    phase: "lobby",
    mode,
    rounds: mode.rounds,
    advance: "auto",
    playerIds: [],
    soundIds: [],
    roundTotals: [],
    roundFavorites: [],
  };
}

const allIn = (ids: ReadonlySet<string>, playerIds: readonly string[]) =>
  playerIds.every((id) => ids.has(id));

const allSubmitted = (round: GameRound, playerIds: readonly string[]) =>
  playerIds.every((id) => round.skippedIds.has(id) || round.takeDurationsMs.has(id));

function onTimeout(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  switch (state.phase) {
    case "wheel":
      return load(state, round, ctx);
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
      if (round.index + 1 < state.rounds) return spin(state, round.index + 1, ctx);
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
  const unrevealed = position > round.maxRevealIndex;
  if (state.phase === "reveal" && (unrevealed || position === round.revealIndex)) {
    const next = {
      ...round,
      revealOrder: round.revealOrder.filter((id) => id !== playerId),
      maxRevealIndex: unrevealed ? round.maxRevealIndex : round.maxRevealIndex - 1,
    };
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
      const { playerIds, soundIds, rounds = state.mode.rounds, advance = "auto" } = event;
      const fresh = {
        ...state,
        playerIds,
        soundIds,
        rounds,
        advance,
        roundTotals: [],
        roundFavorites: [],
      };
      return spin(fresh, 0, ctx);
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

    case "reveal_player": {
      const index = reachableRevealIndex(state, event.playerId);
      if (state.phase !== "reveal" || !round || index === null) return unchanged(state);
      return reveal(state, round, index, ctx);
    }

    case "favorite": {
      if (!round || !canFavorite(state, event.playerId, event.targetId)) return unchanged(state);
      const favorites = new Map(round.favorites).set(event.playerId, event.targetId);
      return unchanged({ ...state, round: { ...round, favorites } });
    }

    case "timeout":
      if (!round || event.phase !== state.phase || event.stepId !== round.stepId) {
        return unchanged(state);
      }
      return onTimeout(state, round, ctx);
  }
}
