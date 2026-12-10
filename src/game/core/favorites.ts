import type { RoundTotals } from "./leaderboard";
import type { GameRound, GameState } from "./types";

export type FavoriteResults = {
  roundId: string;
  votes: Record<string, number>;
  totals: Record<string, number>;
};

export function canFavorite(
  { phase, round, playerIds }: GameState,
  voterId: string,
  targetId: string,
): boolean {
  if (phase !== "reveal" || !round || voterId === targetId || !playerIds.includes(voterId)) {
    return false;
  }
  const position = round.revealOrder.indexOf(targetId);
  return position !== -1 && position <= round.maxRevealIndex;
}

export function tallyFavorites(round: GameRound, playerIds: readonly string[]): RoundTotals {
  const votes: Record<string, number> = {};
  for (const [voterId, targetId] of round.favorites) {
    if (playerIds.includes(voterId) && playerIds.includes(targetId)) {
      votes[targetId] = (votes[targetId] ?? 0) + 1;
    }
  }
  return votes;
}

export function favoriteResults({ round, playerIds, roundFavorites }: GameState) {
  if (!round) return undefined;
  const totals: Record<string, number> = {};
  for (const votes of roundFavorites) {
    for (const [playerId, count] of Object.entries(votes)) {
      if (playerIds.includes(playerId)) totals[playerId] = (totals[playerId] ?? 0) + count;
    }
  }
  const results: FavoriteResults = {
    roundId: round.id,
    votes: tallyFavorites(round, playerIds),
    totals,
  };
  return results;
}
