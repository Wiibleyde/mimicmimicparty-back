import { visiblePlayerIds } from "./selectors";
import type { ChainState, GameRound, GameState, Phase } from "./types";

const TURN_PHASES: readonly Phase[] = ["loading", "listening", "imitating"];

export const isTurnPhase = (phase: Phase) => TURN_PHASES.includes(phase);

export function activePlayerId({ phase, round }: GameState): string | null {
  if (!round?.chain || !isTurnPhase(phase)) return null;
  return round.chain.order[round.chain.activeIndex] ?? null;
}

const sourceBefore = (chain: ChainState, index: number): string | null =>
  chain.order.slice(0, index).findLast((id) => chain.audioIds.has(id)) ?? null;

export const chainSourceId = (round: GameRound): string | null =>
  round.chain ? sourceBefore(round.chain, round.chain.activeIndex) : null;

export type ChainLinkStatus = "waiting" | "active" | "done" | "missed";

type ChainLinkState = {
  playerId: string;
  sourcePlayerId: string | null;
  status: ChainLinkStatus;
  revealed: boolean;
  originalScore: number | null;
  previousScore: number | null;
};

function linkStatus(state: GameState, chain: ChainState, index: number): ChainLinkStatus {
  const playerId = chain.order[index] as string;
  if (state.round?.takeDurationsMs.has(playerId)) return "done";
  if (index === chain.activeIndex && activePlayerId(state) === playerId) return "active";
  return index < chain.activeIndex || !state.playerIds.includes(playerId) ? "missed" : "waiting";
}

export function chainLinks(state: GameState): ChainLinkState[] {
  const { round } = state;
  const chain = round?.chain;
  if (!round || !chain) return [];
  const visibleIds = new Set(visiblePlayerIds(state));
  return chain.order.map((playerId, index) => {
    const status = linkStatus(state, chain, index);
    const revealed = status === "done" && visibleIds.has(playerId);
    return {
      playerId,
      sourcePlayerId: status === "waiting" ? null : sourceBefore(chain, index),
      status,
      revealed,
      originalScore: revealed ? (chain.originalScores[playerId]?.total ?? null) : null,
      previousScore: revealed ? (round.scores[playerId]?.total ?? null) : null,
    };
  });
}
