import { chainReady, chainSubmit } from "./chain-steps";
import { canFavorite } from "./favorites";
import { allIn, allSubmitted, onPlayerLeft, onTimeout } from "./round-events";
import { listen, reveal, spin, startReveals, takeDuration, unchanged } from "./round-steps";
import { reachableRevealIndex } from "./selectors";
import type { GameEvent, GameMode, GameState, Transition, TransitionContext } from "./types";

export function initialState(mode: GameMode): GameState {
  return {
    phase: "lobby",
    mode,
    rounds: mode.rounds,
    playerIds: [],
    soundIds: [],
    roundTotals: [],
    roundFavorites: [],
  };
}

export function transition(state: GameState, event: GameEvent, ctx: TransitionContext): Transition {
  const { round } = state;
  switch (event.type) {
    case "start": {
      if (state.phase !== "lobby") return unchanged(state);
      const { playerIds, soundIds, rounds = state.mode.rounds } = event;
      const fresh = { ...state, playerIds, soundIds, rounds, roundTotals: [], roundFavorites: [] };
      return spin(fresh, 0, ctx);
    }

    case "ready": {
      if (round?.chain) return chainReady(state, round, event.playerId, ctx);
      if (state.phase !== "loading" || !round || round.readyIds.has(event.playerId)) {
        return unchanged(state);
      }
      const next = { ...round, readyIds: new Set([...round.readyIds, event.playerId]) };
      if (allIn(next.readyIds, state.playerIds)) return listen(state, next, ctx);
      return { state: { ...state, round: next }, effects: [{ type: "ready_progress" }] };
    }

    case "submit": {
      if (round?.chain) return chainSubmit(state, round, round.chain, event, ctx);
      if (
        state.phase !== "imitating" ||
        !round ||
        round.takeDurationsMs.has(event.playerId) ||
        round.skippedIds.has(event.playerId)
      ) {
        return unchanged(state);
      }
      const durationMs = takeDuration(state, event.durationMs);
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
