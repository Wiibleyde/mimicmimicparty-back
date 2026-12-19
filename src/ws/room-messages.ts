import { favoriteResults } from "../game/core/favorites";
import { computeLeaderboard } from "../game/core/leaderboard";
import { turnPlayerId } from "../game/core/mystery-selectors";
import {
  revealedPlayerId,
  revealedScore,
  revealedTotal,
  ruledScores,
  visibleScores,
} from "../game/core/selectors";
import { cameraPlayerId, isVoiceOpen } from "../game/core/voice-policy";
import type { Room } from "../game/runtime/room";
import { roundResults } from "../game/scoring/take";
import { playbackPath } from "../modules/sounds/service";
import { takeService } from "../modules/takes/service";
import { phaseChain } from "./chain-messages";
import { hidesSound, phaseMystery } from "./mystery-messages";
import type { ServerMessage } from "./protocol";
import { phaseVote } from "./vote-messages";

export function playersUpdated({ hostId, players }: Room): ServerMessage {
  return { type: "players_updated", payload: { hostId, players } };
}

export function settingsUpdated({ settings }: Room): ServerMessage {
  return { type: "settings_updated", payload: settings };
}

export function voiceState({ settings, game }: Room): ServerMessage {
  const { voiceChatMode } = settings;
  return {
    type: "voice_state",
    payload: {
      open: isVoiceOpen(voiceChatMode, game),
      cameraPlayerId: cameraPlayerId(voiceChatMode, game),
    },
  };
}

function phaseChanged(room: Room, viewerId: string): ServerMessage {
  const { phase, round, rounds, mode } = room.game;
  const soundId = hidesSound(room, viewerId) ? null : (round?.soundId ?? null);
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
            soundId,
            soundUrl: soundId ? playbackPath(soundId) : null,
            startAt: round.startAt ?? null,
            skippedIds: [...round.skippedIds],
            revealOrder: [...round.revealOrder],
            revealedPlayerId: revealedPlayerId(round),
            takeUrl: takeService.revealedTakeUrl(room),
            revealedScore: revealedScore(room.game),
            revealedTotal: revealedTotal(room.game),
            scores: visibleScores(room.game),
            chain: phaseChain(room),
            mystery: phaseMystery(room, viewerId),
            vote: phaseVote(room),
          }
        : null,
      deadline: round?.deadline ?? null,
    },
  };
}

function readyCounts({ round, playerIds, ...game }: Room["game"]) {
  if (!round?.chain && !round?.mystery) {
    return { ready: round?.readyIds.size ?? 0, total: playerIds.length };
  }
  const active = turnPlayerId({ round, playerIds, ...game });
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

/** `phase_changed` dépend du destinataire en Son mystère : il se construit par joueur. */
export function phaseMessages(room: Room, viewerId: string): ServerMessage[] {
  const { phase, round, playerIds } = room.game;
  const messages: ServerMessage[] = [];
  if (phase === "wheel" && round?.index === 0) messages.push({ type: "game_started" });
  messages.push(phaseChanged(room, viewerId));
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
