import { activePlayerId, chainSourceId } from "./chain-selectors";
import { enter, listen, reveal, takeDuration, unchanged } from "./round-steps";
import type {
  ChainState,
  GameEvent,
  GameRound,
  GameState,
  Transition,
  TransitionContext,
} from "./types";

function revealChain(
  state: GameState,
  round: GameRound,
  chain: ChainState,
  ctx: TransitionContext,
) {
  const revealOrder = chain.order.filter(
    (id) => round.takeDurationsMs.has(id) && state.playerIds.includes(id),
  );
  const ended = { ...chain, activeIndex: chain.order.length };
  return reveal(state, { ...round, chain: ended, revealOrder }, 0, ctx);
}

function loadLink(
  state: GameState,
  round: GameRound,
  chain: ChainState,
  from: number,
  ctx: TransitionContext,
): Transition {
  const offset = chain.order.slice(from).findIndex((id) => state.playerIds.includes(id));
  if (offset === -1) return revealChain(state, round, chain, ctx);
  const next: GameRound = {
    ...round,
    readyIds: new Set(),
    startAt: undefined,
    deadline: ctx.now + ctx.loadingTimeoutMs,
    chain: { ...chain, activeIndex: from + offset },
  };
  return enter(state, "loading", next, ctx, ctx.loadingTimeoutMs);
}

const nextLink = (state: GameState, round: GameRound, chain: ChainState, ctx: TransitionContext) =>
  loadLink(state, round, chain, chain.activeIndex + 1, ctx);

export function chainTimeout(
  state: GameState,
  round: GameRound,
  chain: ChainState,
  ctx: TransitionContext,
): Transition | null {
  switch (state.phase) {
    case "wheel":
      return loadLink(state, round, chain, 0, ctx);
    case "loading":
    case "imitating":
      return nextLink(state, round, chain, ctx);
    default:
      return null;
  }
}

export function chainReady(
  state: GameState,
  round: GameRound,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  if (state.phase !== "loading" || activePlayerId(state) !== playerId) return unchanged(state);
  const next = { ...round, readyIds: new Set([playerId]) };
  const sourceId = chainSourceId(round);
  if (sourceId === null) return listen(state, next, ctx);
  const { takeListeningPaddingMs } = state.mode.durations;
  const sourceMs = (round.takeDurationsMs.get(sourceId) ?? 0) + takeListeningPaddingMs;
  return listen(state, next, ctx, sourceMs);
}

export function chainSubmit(
  state: GameState,
  round: GameRound,
  chain: ChainState,
  event: Extract<GameEvent, { type: "submit" }>,
  ctx: TransitionContext,
): Transition {
  const { playerId } = event;
  if (state.phase !== "imitating" || activePlayerId(state) !== playerId || !event.chain) {
    return unchanged(state);
  }
  const next: GameRound = {
    ...round,
    takeDurationsMs: new Map(round.takeDurationsMs).set(
      playerId,
      takeDuration(state, event.durationMs),
    ),
    scores: { ...round.scores, [playerId]: event.score },
    offsetsMs: { ...round.offsetsMs, [playerId]: event.offsetMs ?? null },
  };
  const linked: ChainState = {
    ...chain,
    originalScores: { ...chain.originalScores, [playerId]: event.chain.originalScore },
    features: new Map(chain.features).set(playerId, event.chain.features),
    audioIds: event.chain.hasAudio ? new Set([...chain.audioIds, playerId]) : chain.audioIds,
  };
  return nextLink(state, { ...next, chain: linked }, linked, ctx);
}

export function chainPlayerLeft(
  state: GameState,
  left: GameState,
  round: GameRound,
  chain: ChainState,
  playerId: string,
  ctx: TransitionContext,
): Transition {
  if (activePlayerId(state) !== playerId) return unchanged({ ...left, round });
  return nextLink(left, round, chain, ctx);
}
