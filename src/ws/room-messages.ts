import { activePlayerId } from "../game/core/chain-selectors";
import { favoriteResults } from "../game/core/favorites";
import { computeLeaderboard } from "../game/core/leaderboard";
import {
  revealedPlayerId,
  revealedScore,
  revealedTotal,
  ruledScores,
  visibleScores,
} from "../game/core/selectors";
import type { Room } from "../game/runtime/room";
import { roundResults } from "../game/scoring/take";
import { playbackPath } from "../modules/sounds/service";
import { takeService } from "../modules/takes/service";
import { phaseChain } from "./chain-messages";
import type { ServerMessage } from "./protocol";

export function playersUpdated({ hostId, players }: Room): ServerMessage {
  return { type: "players_updated", payload: { hostId, players } };
}

export function settingsUpdated({ settings }: Room): ServerMessage {
  return { type: "settings_updated", payload: settings };
}

function phaseChanged(room: Room): ServerMessage {
  const { phase, round, rounds, mode } = room.game;
  return {
    type: "phase_changed",
    payload: {
      phase,
      round: round
        ? {
            id: round.id,
            index: round.index,
            total: rounds,
            mode: mode.id,
            rule: round.rule,
            soundId: round.soundId,
            soundUrl: round.soundId ? playbackPath(round.soundId) : null,
            startAt: round.startAt ?? null,
            skippedIds: [...round.skippedIds],
            revealOrder: [...round.revealOrder],
            revealedPlayerId: revealedPlayerId(round),
            takeUrl: takeService.revealedTakeUrl(room),
            revealedScore: revealedScore(room.game),
            revealedTotal: revealedTotal(room.game),
            scores: visibleScores(room.game),
            chain: phaseChain(room),
          }
        : null,
      deadline: round?.deadline ?? null,
    },
  };
}

function readyCounts({ round, playerIds, ...game }: Room["game"]) {
  if (!round?.chain) return { ready: round?.readyIds.size ?? 0, total: playerIds.length };
  const active = activePlayerId({ round, playerIds, ...game });
  return { ready: active && round.readyIds.has(active) ? 1 : 0, total: 1 };
}

export function readyProgress({ game }: Room): ServerMessage | undefined {
  if (!game.round) return undefined;
  return { type: "ready_progress", payload: { roundId: game.round.id, ...readyCounts(game) } };
}

export const replayTakes = ({ code }: Room): ServerMessage => ({
  type: "replay_takes",
  payload: { takes: takeService.replays.list(code) },
});

export function phaseMessages(room: Room): ServerMessage[] {
  const { phase, round, playerIds } = room.game;
  const messages: ServerMessage[] = [];
  if (phase === "wheel" && round?.index === 0) messages.push({ type: "game_started" });
  messages.push(phaseChanged(room));
  const progress = readyProgress(room);
  if (phase === "loading" && progress) messages.push(progress);
  if (phase === "listening" && round?.startAt !== undefined) {
    messages.push({
      type: "round_started",
      payload: { roundId: round.id, startAt: round.startAt },
    });
  }
  if (phase === "results" && round) {
    messages.push({
      type: "round_results",
      payload: roundResults(round.id, playerIds, ruledScores(round)),
    });
  }
  if (phase === "results" || phase === "finished") {
    const entries = computeLeaderboard(room.game.roundTotals, playerIds);
    messages.push({ type: "leaderboard", payload: { entries } });
    const favorites = favoriteResults(room.game);
    if (favorites) messages.push({ type: "favorites", payload: favorites });
  }
  if (phase === "finished") {
    messages.push({ type: "titles", payload: { titles: [...room.game.titles] } });
    messages.push(replayTakes(room));
  }
  return messages;
}
