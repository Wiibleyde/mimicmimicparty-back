import type { GameState } from "./types";

export function voteCandidateIds({ round, playerIds }: GameState): string[] {
  return round?.revealOrder.filter((id) => playerIds.includes(id)) ?? [];
}

export const canVote = (state: GameState, targetId: string) =>
  state.phase === "voting" &&
  state.round?.vote?.status === "open" &&
  voteCandidateIds(state).includes(targetId);

export function voteCounts(state: GameState): Record<string, number> {
  const counts = Object.fromEntries(voteCandidateIds(state).map((id) => [id, 0]));
  for (const targetId of state.round?.vote?.ballots.values() ?? []) {
    const count = counts[targetId];
    if (count !== undefined) counts[targetId] = count + 1;
  }
  return counts;
}

/** Plusieurs gagnants en cas d'égalité, aucun sans vote. */
export function voteWinnerIds(state: GameState): string[] {
  if (state.round?.vote?.status !== "closed") return [];
  const counts = voteCounts(state);
  const best = Math.max(0, ...Object.values(counts));
  return best === 0 ? [] : voteCandidateIds(state).filter((id) => counts[id] === best);
}
