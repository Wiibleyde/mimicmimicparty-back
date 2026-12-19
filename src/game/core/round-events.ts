import { isTurnPhase } from "./chain-selectors";
import { chainPlayerLeft, chainTimeout } from "./chain-steps";
import { isBeforeGuessing, nextRoundIndex } from "./mystery-selectors";
import { mysteryPlayerLeft, mysteryTimeout } from "./mystery-steps";
import {
  finish,
  funnyVote,
  imitate,
  listen,
  load,
  results,
  reveal,
  spin,
  startReveals,
  unchanged,
} from "./round-steps";
import type { GameRound, GameState, Transition, TransitionContext } from "./types";
import { closeVote, votingPlayerLeft } from "./vote-steps";

/** À deux, chacun n'a qu'un seul choix : le vote ne départage personne. */
const FUNNY_VOTE_MIN_PLAYERS = 3;

export const allIn = (ids: ReadonlySet<string>, playerIds: readonly string[]) =>
  playerIds.every((id) => ids.has(id));

export const allSubmitted = (round: GameRound, playerIds: readonly string[]) =>
  playerIds.every((id) => round.skippedIds.has(id) || round.takeDurationsMs.has(id));

/** Sans la roue, la manche s'ouvre directement sur l'étape qui la suit. */
export function startRound(state: GameState, index: number, ctx: TransitionContext): Transition {
  const spun = spin(state, index, ctx);
  if (state.wheel || !spun.state.round) return spun;
  return onTimeout(spun.state, spun.state.round, ctx);
}

export function onTimeout(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const special =
    (round.chain && chainTimeout(state, round, round.chain, ctx)) ||
    (round.mystery && mysteryTimeout(state, round, ctx));
  if (special) return special;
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
    case "voting":
      return closeVote(state, round, ctx);
    case "results": {
      const index = nextRoundIndex(state, round.index + 1);
      if (index !== null) return startRound(state, index, ctx);
      if (state.playerIds.length < FUNNY_VOTE_MIN_PLAYERS) return finish(state, round, ctx);
      return funnyVote(state, round, ctx);
    }
    case "funny_vote":
      return finish(state, round, ctx);
    default:
      return unchanged(state);
  }
}

export function onPlayerLeft(
  state: GameState,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  const playerIds = state.playerIds.filter((id) => id !== playerId);
  const left = { ...state, playerIds };
  if (!state.round) return unchanged(left);
  const skippedIds = new Set([...state.round.skippedIds].filter((id) => id !== playerId));
  const round = { ...state.round, skippedIds };
  if (round.chain && isTurnPhase(state.phase)) {
    return chainPlayerLeft(state, left, round, round.chain, playerId, ctx);
  }
  if (round.mystery && (isBeforeGuessing(state.phase) || state.phase === "guessing")) {
    return mysteryPlayerLeft(state, left, round, round.mystery, playerId, ctx);
  }
  if (state.phase === "loading") {
    const readyIds = new Set([...round.readyIds].filter((id) => id !== playerId));
    const next = { ...round, readyIds };
    if (allIn(readyIds, playerIds)) return listen(left, next, ctx);
    return { state: { ...left, round: next }, effects: [{ type: "ready_progress" }] };
  }
  if (state.phase === "voting") return votingPlayerLeft(left, round, playerId, ctx);
  if (state.phase === "funny_vote") {
    const funnyVotes = new Map(
      [...state.funnyVotes].filter(
        ([voterId, targetId]) => voterId !== playerId && targetId !== playerId,
      ),
    );
    const next = { ...left, funnyVotes };
    if (playerIds.length < FUNNY_VOTE_MIN_PLAYERS || allIn(new Set(funnyVotes.keys()), playerIds)) {
      return finish(next, round, ctx);
    }
    return unchanged({ ...next, round });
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
