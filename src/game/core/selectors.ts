import type { TakeScore } from "../scoring/take";
import type { GameRound, GameState } from "./types";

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

export function visibleScores({ phase, round, playerIds }: GameState): Record<string, number> {
  if (!round) return {};
  const visibleIds =
    phase === "reveal"
      ? round.revealOrder.slice(0, round.maxRevealIndex + 1)
      : phase === "results" || phase === "finished"
        ? playerIds
        : [];
  return Object.fromEntries(visibleIds.map((id) => [id, round.scores[id]?.total ?? 0]));
}
