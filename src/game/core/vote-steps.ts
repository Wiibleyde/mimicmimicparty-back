import { enter, results, unchanged } from "./round-steps";
import type { GameRound, GameState, Transition, TransitionContext } from "./types";
import { canVote, voteCandidateIds } from "./vote-selectors";

export function openVote(state: GameState, durationMs: number, ctx: TransitionContext): Transition {
  const { phase, round } = state;
  if (phase !== "voting" || round?.vote?.status !== "pending") return unchanged(state);
  const next: GameRound = {
    ...round,
    vote: { ...round.vote, status: "open" },
    deadline: ctx.now + durationMs,
  };
  return enter(state, "voting", next, ctx, durationMs);
}

/** Le dernier choix d'un spectateur remplace le précédent. */
export function castVote(state: GameState, voterId: string, targetId: string): Transition {
  const { round } = state;
  if (!round?.vote || !canVote(state, targetId)) return unchanged(state);
  const ballots = new Map(round.vote.ballots).set(voterId, targetId);
  return {
    state: { ...state, round: { ...round, vote: { ...round.vote, ballots } } },
    effects: [{ type: "votes_changed" }],
  };
}

export function closeVote(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const vote = round.vote && { ...round.vote, status: "closed" as const };
  return results(state, { ...round, vote }, ctx);
}

export function votingPlayerLeft(
  left: GameState,
  round: GameRound,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  const ballots = new Map(
    [...(round.vote?.ballots ?? [])].filter(([, targetId]) => targetId !== playerId),
  );
  const next: GameRound = { ...round, vote: round.vote && { ...round.vote, ballots } };
  const state = { ...left, round: next };
  if (voteCandidateIds(state).length === 0) return closeVote(state, next, ctx);
  return { state, effects: [{ type: "phase_changed" }] };
}
