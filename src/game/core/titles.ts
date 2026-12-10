import type { GameState } from "./types";

export type GameTitle = {
  id: "funniest";
  playerIds: string[];
};

export function canVoteFunniest(
  { phase, playerIds }: GameState,
  voterId: string,
  targetId: string,
): boolean {
  if (phase !== "funny_vote" || voterId === targetId) return false;
  return playerIds.includes(voterId) && playerIds.includes(targetId);
}

export function awardTitles(
  votes: ReadonlyMap<string, string>,
  playerIds: readonly string[],
): GameTitle[] {
  const counts = new Map<string, number>();
  for (const [voterId, targetId] of votes) {
    if (playerIds.includes(voterId) && playerIds.includes(targetId)) {
      counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
    }
  }
  const best = Math.max(0, ...counts.values());
  if (best === 0) return [];
  const winners = [...counts].filter(([, count]) => count === best).map(([id]) => id);
  return [{ id: "funniest", playerIds: winners }];
}
