export type RoundTotals = Readonly<Record<string, number>>;

export type LeaderboardEntry = {
  playerId: string;
  total: number;
  bestRound: number;
  rank: number;
};

export function computeLeaderboard(
  rounds: readonly RoundTotals[],
  playerIds: readonly string[],
): LeaderboardEntry[] {
  const sorted = playerIds
    .map((playerId) => {
      const scores = rounds.map((round) => round[playerId] ?? 0);
      return {
        playerId,
        total: scores.reduce((sum, score) => sum + score, 0),
        bestRound: Math.max(0, ...scores),
        rank: 0,
      };
    })
    .sort((a, b) => b.total - a.total || b.bestRound - a.bestRound);
  sorted.forEach((entry, index) => {
    const previous = sorted[index - 1];
    const tied =
      previous && previous.total === entry.total && previous.bestRound === entry.bestRound;
    entry.rank = tied ? previous.rank : index + 1;
  });
  return sorted;
}
