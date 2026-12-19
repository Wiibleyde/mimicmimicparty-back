import type { GameState } from "./types";

/** Meilleures prises du round, de la mieux à la moins bien notée. Une prise à 0 n'est pas retenue. */
export function bestTakes(
  { round, playerIds }: GameState,
  count: number,
  isEligible: (playerId: string) => boolean,
): { playerId: string; score: number }[] {
  if (!round) return [];
  return round.revealOrder
    .filter((id) => playerIds.includes(id) && isEligible(id))
    .map((playerId) => ({ playerId, score: round.scores[playerId]?.total ?? 0 }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}
