import type { TakeScore } from "../scoring/take";
import type { GameRound, GameState, Phase } from "./types";
import { applyRule } from "./wheel-rules";

const SCORED_PHASES: readonly Phase[] = ["voting", "results", "funny_vote", "finished"];

export const revealedPlayerId = (round: GameRound): string | null =>
  round.revealOrder[round.revealIndex] ?? null;

export function reachableRevealIndex(
  { round, playerIds }: GameState,
  playerId: string,
): number | null {
  if (!round || !playerIds.includes(playerId)) return null;
  const index = round.revealOrder.indexOf(playerId);
  return index !== -1 && index <= round.maxRevealIndex + 1 ? index : null;
}

export function revealedScore({ phase, round }: GameState): TakeScore | null {
  const playerId = phase === "reveal" && round ? revealedPlayerId(round) : null;
  return (playerId && round?.scores[playerId]) || null;
}

export function revealedTotal(state: GameState): number | null {
  const score = revealedScore(state);
  return score && state.round ? applyRule(state.round.rule, score).total : null;
}

export function ruledScores(round: GameRound): Record<string, TakeScore> {
  return Object.fromEntries(
    Object.entries(round.scores).map(([id, score]) => [id, applyRule(round.rule, score)]),
  );
}

export function visiblePlayerIds({ phase, round, playerIds }: GameState): readonly string[] {
  if (!round) return [];
  if (phase === "reveal") return round.revealOrder.slice(0, round.maxRevealIndex + 1);
  return SCORED_PHASES.includes(phase) ? playerIds : [];
}

export function visibleScores(state: GameState): Record<string, number> {
  if (!state.round) return {};
  const scores = ruledScores(state.round);
  return Object.fromEntries(visiblePlayerIds(state).map((id) => [id, scores[id]?.total ?? 0]));
}
