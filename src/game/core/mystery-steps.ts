import { allGuessed, canGuess, guesserIds, isBeforeGuessing } from "./mystery-selectors";
import { enter, listen, results, takeDuration, unchanged } from "./round-steps";
import type {
  GameEvent,
  GameRound,
  GameState,
  MysteryRound,
  Transition,
  TransitionContext,
} from "./types";

function guessing(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const guessingMs = state.mode.mystery?.guessingMs ?? 0;
  const next = { ...round, startAt: ctx.now, deadline: ctx.now + guessingMs };
  return enter(state, "guessing", next, ctx, guessingMs);
}

export function mysteryReady(
  state: GameState,
  round: GameRound,
  mystery: MysteryRound,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  if (state.phase !== "loading" || playerId !== mystery.imitatorId) return unchanged(state);
  return listen(state, { ...round, readyIds: new Set([playerId]) }, ctx);
}

/** Sans audio stocké ou sans devineur, il n'y a rien à deviner : le round se termine sans points. */
export function mysterySubmit(
  state: GameState,
  round: GameRound,
  mystery: MysteryRound,
  event: Extract<GameEvent, { type: "submit" }>,
  ctx: TransitionContext,
): Transition {
  if (state.phase !== "imitating" || event.playerId !== mystery.imitatorId) {
    return unchanged(state);
  }
  const durationMs = takeDuration(state, event.durationMs);
  const next = {
    ...round,
    takeDurationsMs: new Map(round.takeDurationsMs).set(event.playerId, durationMs),
  };
  const guessable = event.hasAudio && guesserIds(state, mystery).length > 0;
  return guessable ? guessing(state, next, ctx) : results(state, next, ctx);
}

export function mysteryGuess(
  state: GameState,
  round: GameRound,
  mystery: MysteryRound,
  event: Extract<GameEvent, { type: "guess" }>,
  ctx: TransitionContext,
): Transition {
  if (!canGuess(state, event.playerId, event.choice)) return unchanged(state);
  const guess = { choice: event.choice, at: ctx.now };
  const guessed = { ...mystery, guesses: new Map(mystery.guesses).set(event.playerId, guess) };
  const next = { ...round, mystery: guessed };
  if (allGuessed(state, guessed)) return results(state, next, ctx);
  return { state: { ...state, round: next }, effects: [{ type: "phase_changed" }] };
}

/** Imitateur pas prêt, pas de prise à temps, ou fin de la devinette : place aux résultats. */
export function mysteryTimeout(
  state: GameState,
  round: GameRound,
  ctx: TransitionContext,
): Transition | null {
  const { phase } = state;
  if (phase === "loading" || phase === "imitating" || phase === "guessing") {
    return results(state, round, ctx);
  }
  return null;
}

export function mysteryPlayerLeft(
  state: GameState,
  left: GameState,
  round: GameRound,
  mystery: MysteryRound,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  const imitatorLeft = playerId === mystery.imitatorId && isBeforeGuessing(state.phase);
  if (imitatorLeft || (state.phase === "guessing" && allGuessed(left, mystery))) {
    return results(left, round, ctx);
  }
  return unchanged({ ...left, round });
}
