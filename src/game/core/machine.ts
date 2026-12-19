import { chainReady, chainSubmit } from "./chain-steps";
import { canFavorite } from "./favorites";
import { mysteryGuess, mysteryReady, mysterySubmit } from "./mystery-steps";
import { allIn, allSubmitted, onPlayerLeft, onTimeout, startRound } from "./round-events";
import { finish, listen, reveal, startReveals, takeDuration, unchanged } from "./round-steps";
import { reachableRevealIndex } from "./selectors";
import { canVoteFunniest } from "./titles";
import type { GameEvent, GameMode, GameState, Phase, Transition, TransitionContext } from "./types";
import { castVote, openVote } from "./vote-steps";

export const NEXT_PHASES: readonly Phase[] = ["reveal", "voting", "results", "funny_vote"];

export function initialState(mode: GameMode): GameState {
  return {
    phase: "lobby",
    mode,
    rounds: mode.rounds,
    advance: "auto",
    wheel: true,
    playerIds: [],
    soundIds: [],
    roundTotals: [],
    roundFavorites: [],
    roundTakes: [],
    funnyVotes: new Map(),
    titles: [],
  };
}

export function transition(state: GameState, event: GameEvent, ctx: TransitionContext): Transition {
  const { round } = state;
  switch (event.type) {
    case "start": {
      if (state.phase !== "lobby") return unchanged(state);
      const { playerIds, soundIds, rounds = state.mode.rounds, mystery } = event;
      const { advance = "auto", wheel = true } = event;
      const fresh = {
        ...state,
        playerIds,
        soundIds,
        rounds,
        mystery,
        advance,
        wheel,
        roundTotals: [],
        roundFavorites: [],
        roundTakes: [],
        funnyVotes: new Map<string, string>(),
        titles: [],
      };
      return startRound(fresh, 0, ctx);
    }

    case "ready": {
      if (round?.chain) return chainReady(state, round, event.playerId, ctx);
      if (round?.mystery) return mysteryReady(state, round, round.mystery, event.playerId, ctx);
      if (state.phase !== "loading" || !round || round.readyIds.has(event.playerId)) {
        return unchanged(state);
      }
      const next = { ...round, readyIds: new Set([...round.readyIds, event.playerId]) };
      if (allIn(next.readyIds, state.playerIds)) return listen(state, next, ctx);
      return { state: { ...state, round: next }, effects: [{ type: "ready_progress" }] };
    }

    case "submit": {
      if (round?.chain) return chainSubmit(state, round, round.chain, event, ctx);
      if (round?.mystery) return mysterySubmit(state, round, round.mystery, event, ctx);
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
      const offsetsMs = { ...round.offsetsMs, [event.playerId]: event.offsetMs ?? null };
      const next = { ...round, takeDurationsMs, scores, offsetsMs };
      if (allSubmitted(next, state.playerIds)) return startReveals(state, next, ctx);
      return unchanged({ ...state, round: next });
    }

    case "player_left":
      return onPlayerLeft(state, event.playerId, ctx);

    case "play_again":
      if (state.phase !== "finished") return unchanged(state);
      return { state: initialState(state.mode), effects: [{ type: "phase_changed" }] };

    case "next":
      if (!round || !NEXT_PHASES.includes(state.phase)) {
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

    case "funny_vote": {
      if (!round || !canVoteFunniest(state, event.playerId, event.targetId))
        return unchanged(state);
      const funnyVotes = new Map(state.funnyVotes).set(event.playerId, event.targetId);
      const next = { ...state, funnyVotes };
      if (allIn(new Set(funnyVotes.keys()), state.playerIds)) return finish(next, round, ctx);
      return unchanged(next);
    }

    case "guess":
      if (!round?.mystery) return unchanged(state);
      return mysteryGuess(state, round, round.mystery, event, ctx);

    case "open_vote":
      return openVote(state, event.durationMs, ctx);

    case "vote":
      return castVote(state, event.voterId, event.targetId);

    case "timeout":
      if (!round || event.phase !== state.phase || event.stepId !== round.stepId) {
        return unchanged(state);
      }
      return onTimeout(state, round, ctx);
  }
}
