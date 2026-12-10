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
  if (phase !== "reveal" || !round || voterId === targetId) return false;
  if (!playerIds.includes(voterId) || !playerIds.includes(targetId)) return false;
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

function addPresent(
  sum: Record<string, number>,
  votes: RoundTotals,
  playerIds: readonly string[],
): Record<string, number> {
  for (const [playerId, count] of Object.entries(votes)) {
    if (playerIds.includes(playerId)) sum[playerId] = (sum[playerId] ?? 0) + count;
  }
  return sum;
}

export function favoriteResults({
  round,
  playerIds,
  roundFavorites,
}: GameState): FavoriteResults | undefined {
  const lastRound = roundFavorites.at(-1);
  if (!round || !lastRound) return undefined;
  return {
    roundId: round.id,
    votes: addPresent({}, lastRound, playerIds),
    totals: roundFavorites.reduce((sum, votes) => addPresent(sum, votes, playerIds), {}),
  };
}
