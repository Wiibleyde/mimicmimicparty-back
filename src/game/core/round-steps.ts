import { tallyFavorites } from "./favorites";
import { mysteryPoints } from "./mystery-scoring";
import { revealedPlayerId, ruledScores } from "./selectors";
import { shuffle } from "./shuffle";
import { awardTitles, roundTakes } from "./titles";
import type { GameRound, GameState, Phase, Transition, TransitionContext } from "./types";
import { voteCandidateIds } from "./vote-selectors";
import { drawRule } from "./wheel-rules";

export function unchanged(state: GameState): Transition {
  return { state, effects: [] };
}

export const takeDuration = (state: GameState, durationMs: number) =>
  Math.min(Math.max(0, durationMs), state.mode.durations.imitatingMs);

export function enter(
  state: GameState,
  phase: Phase,
  round: GameRound,
  ctx: TransitionContext,
  delayMs?: number,
): Transition {
  if (delayMs === undefined) {
    const next = { ...round, stepId: undefined };
    return { state: { ...state, phase, round: next }, effects: [{ type: "phase_changed" }] };
  }
  const stepId = ctx.newId();
  return {
    state: { ...state, phase, round: { ...round, stepId } },
    effects: [
      { type: "phase_changed" },
      { type: "schedule", delayMs, event: { type: "timeout", phase, stepId } },
    ],
  };
}

export function spin(state: GameState, index: number, ctx: TransitionContext): Transition {
  const { wheelMs } = state.mode.durations;
  const round: GameRound = {
    id: ctx.newId(),
    index,
    soundId: state.soundIds[index] ?? null,
    rule: state.wheel ? drawRule(ctx.random) : null,
    readyIds: new Set(),
    takeDurationsMs: new Map(),
    skippedIds: new Set(),
    revealOrder: [],
    revealIndex: 0,
    maxRevealIndex: 0,
    favorites: new Map(),
    scores: {},
    offsetsMs: {},
    startAt: ctx.now,
    deadline: ctx.now + wheelMs,
    chain:
      state.mode.id === "telephone"
        ? {
            order: shuffle(state.playerIds, ctx.random),
            activeIndex: 0,
            originalScores: {},
            features: new Map(),
            audioIds: new Set(),
          }
        : undefined,
    mystery: state.mystery && {
      imitatorId: state.mystery.order[index] as string,
      choices: state.mystery.choices[index] ?? [],
      guesses: new Map(),
    },
    vote: state.mode.id === "public_vote" ? { status: "pending", ballots: new Map() } : undefined,
  };
  return enter(state, "wheel", round, ctx, wheelMs);
}

export function load(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const next = { ...round, startAt: undefined, deadline: ctx.now + ctx.loadingTimeoutMs };
  return enter(state, "loading", next, ctx, ctx.loadingTimeoutMs);
}

export function listen(
  state: GameState,
  round: GameRound,
  ctx: TransitionContext,
  listeningMs = state.mode.durations.listeningMs,
): Transition {
  const startAt = ctx.now + ctx.startDelayMs;
  const deadline = startAt + listeningMs;
  return enter(state, "listening", { ...round, startAt, deadline }, ctx, deadline - ctx.now);
}

export function imitate(state: GameState, round: GameRound, ctx: TransitionContext): Transition {
  const { countdownMs, imitatingMs, submitGraceMs } = state.mode.durations;
  const phaseMs = countdownMs + imitatingMs;
  const deadline = ctx.now + phaseMs;
  return enter(state, "imitating", { ...round, deadline }, ctx, phaseMs + submitGraceMs);
}

const roundTotals = (state: GameState, round: GameRound) =>
  round.mystery
    ? mysteryPoints(state, round)
    : Object.fromEntries(Object.entries(ruledScores(round)).map(([id, s]) => [id, s.total]));

export function results(state: GameState, round: GameRound, ctx: TransitionContext) {
  const totals = roundTotals(state, round);
  const { resultsMs } = state.mode.durations;
  const next = {
    ...state,
    roundTotals: [...state.roundTotals, totals],
    roundFavorites: [...state.roundFavorites, tallyFavorites(round, state.playerIds)],
    roundTakes: [...state.roundTakes, roundTakes(round)],
  };
  const delayMs = state.advance === "manual" ? undefined : resultsMs;
  const deadline = delayMs === undefined ? undefined : ctx.now + resultsMs;
  return enter(next, "results", { ...round, deadline }, ctx, delayMs);
}

export function reveal(state: GameState, round: GameRound, from: number, ctx: TransitionContext) {
  const offset = round.revealOrder.slice(from).findIndex((id) => state.playerIds.includes(id));
  const revealIndex = offset === -1 ? round.revealOrder.length : from + offset;
  const next = {
    ...round,
    revealIndex,
    maxRevealIndex: Math.max(round.maxRevealIndex, revealIndex),
  };
  const playerId = revealedPlayerId(next);
  if (playerId === null) {
    const votable = round.vote && voteCandidateIds({ ...state, round: next }).length > 0;
    if (!votable) return results(state, next, ctx);
    return enter(state, "voting", { ...next, deadline: undefined }, ctx);
  }
  const { listeningMs, revealPaddingMs } = state.mode.durations;
  const originalMs = round.chain && revealIndex === 0 ? listeningMs : 0;
  const durationMs = originalMs + (round.takeDurationsMs.get(playerId) ?? 0) + revealPaddingMs;
  const delayMs = state.advance === "manual" ? undefined : durationMs;
  const deadline = delayMs === undefined ? undefined : ctx.now + durationMs;
  return enter(state, "reveal", { ...next, deadline }, ctx, delayMs);
}

export function startReveals(state: GameState, round: GameRound, ctx: TransitionContext) {
  const submitted = state.playerIds.filter((id) => round.takeDurationsMs.has(id));
  return reveal(state, { ...round, revealOrder: shuffle(submitted, ctx.random) }, 0, ctx);
}

export function funnyVote(state: GameState, round: GameRound, ctx: TransitionContext) {
  const { funnyVoteMs } = state.mode.durations;
  return enter(
    state,
    "funny_vote",
    { ...round, deadline: ctx.now + funnyVoteMs },
    ctx,
    funnyVoteMs,
  );
}

export function finish(state: GameState, round: GameRound, ctx: TransitionContext) {
  const titles = awardTitles(state);
  return enter({ ...state, titles }, "finished", { ...round, deadline: undefined }, ctx);
}
