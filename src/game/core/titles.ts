import { computeLeaderboard } from "./leaderboard";
import type { GameRound, GameState } from "./types";

type TakeStats = { pitch: number | null; rhythm: number | null; offsetMs: number | null };

export type RoundTakes = Readonly<Record<string, TakeStats>>;

type AutomaticTitle = {
  id: "most_accurate" | "steadiest" | "latest" | "earliest";
  metric: keyof TakeStats;
  direction: "highest" | "lowest";
  threshold: number;
};

export type GameTitle = {
  id: "funniest" | AutomaticTitle["id"];
  playerIds: string[];
};

const AUTOMATIC_TITLES: readonly AutomaticTitle[] = [
  { id: "most_accurate", metric: "pitch", direction: "highest", threshold: 50 },
  { id: "steadiest", metric: "rhythm", direction: "highest", threshold: 50 },
  { id: "latest", metric: "offsetMs", direction: "highest", threshold: 300 },
  { id: "earliest", metric: "offsetMs", direction: "lowest", threshold: -100 },
];
const MIN_COMPARED_PLAYERS = 2;

export type PlayerStats = TakeStats & { playerId: string; total: number };

export const roundTakes = ({ scores, offsetsMs }: GameRound): RoundTakes =>
  Object.fromEntries(
    Object.entries(scores).map(([id, { pitch, rhythm }]) => [
      id,
      { pitch, rhythm, offsetMs: offsetsMs[id] ?? null },
    ]),
  );

export function canVoteFunniest(
  { phase, playerIds }: GameState,
  voterId: string,
  targetId: string,
): boolean {
  if (phase !== "funny_vote" || voterId === targetId) return false;
  return playerIds.includes(voterId) && playerIds.includes(targetId);
}

function funniestTitle(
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
  const winners = playerIds.filter((id) => counts.get(id) === best);
  return [{ id: "funniest", playerIds: winners }];
}

/** Un titre va à un seul joueur, départagé par le score total ; un joueur n'en reçoit qu'un. */
export function computeTitles(
  stats: readonly PlayerStats[],
  alreadyTitled: readonly string[] = [],
): GameTitle[] {
  const titled = new Set(alreadyTitled);
  return AUTOMATIC_TITLES.flatMap(({ id, metric, direction, threshold }) => {
    const sign = direction === "highest" ? 1 : -1;
    const measured = stats.flatMap(({ playerId, total, [metric]: value }) =>
      value === null ? [] : [{ playerId, total, value: value * sign }],
    );
    if (measured.length < MIN_COMPARED_PLAYERS) return [];
    const [best] = measured
      .filter(({ playerId, value }) => value >= threshold * sign && !titled.has(playerId))
      .sort((a, b) => b.value - a.value || b.total - a.total);
    if (!best) return [];
    titled.add(best.playerId);
    return [{ id, playerIds: [best.playerId] }];
  });
}

function mean(values: readonly (number | null | undefined)[]): number | null {
  const known = values.filter((value) => value != null);
  if (known.length === 0) return null;
  return Math.round(known.reduce((sum, value) => sum + value, 0) / known.length);
}

export function awardTitles(
  state: Pick<GameState, "funnyVotes" | "playerIds" | "roundTotals" | "roundTakes">,
): GameTitle[] {
  const { funnyVotes, playerIds, roundTotals, roundTakes } = state;
  const voted = funniestTitle(funnyVotes, playerIds);
  const stats = computeLeaderboard(roundTotals, playerIds).map(({ playerId, total }) => ({
    playerId,
    total,
    pitch: mean(roundTakes.map((takes) => takes[playerId]?.pitch)),
    rhythm: mean(roundTakes.map((takes) => takes[playerId]?.rhythm)),
    offsetMs: mean(roundTakes.map((takes) => takes[playerId]?.offsetMs)),
  }));
  return [
    ...voted,
    ...computeTitles(
      stats,
      voted.flatMap((title) => title.playerIds),
    ),
  ];
}
