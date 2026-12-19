import { turnPlayerId } from "../core/mystery-selectors";
import { reachableRevealIndex } from "../core/selectors";
import type { SoundFeatures } from "../scoring/features";
import { createStartCommand } from "./game-start";
import { recordPlayback } from "./playback-report";
import type { Room, SoundCatalog } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { RoomEvents } from "./room-events";
import type {
  LobbyReadyResult,
  NextResult,
  PlayAgainResult,
  PlaybackResult,
  ReadyResult,
  RevealPlayerResult,
  SubmitResult,
} from "./room-results";
import { submissionScores } from "./submission-scores";

export type GameCommandsDeps = {
  rooms: Map<string, Room>;
  events: RoomEvents;
  dispatch: Dispatch;
  soundCatalog: SoundCatalog;
  random: () => number;
};

export function createGameCommands({
  rooms,
  events,
  dispatch,
  soundCatalog,
  random,
}: GameCommandsDeps) {
  return {
    ...createStartCommand({ rooms, dispatch, soundCatalog, random }),

    setLobbyReady(code: string, playerId: string, ready: boolean): LobbyReadyResult {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player) return { ok: true };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
      if (player.lobbyReady !== ready) {
        player.lobbyReady = ready;
        events.emit.playersChanged(room);
      }
      return { ok: true };
    },

    playAgain(code: string, playerId: string): PlayAgainResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.game.phase !== "finished") return { ok: false, code: "INVALID_PHASE" };
      clearTimeout(room.phaseTimer);
      room.playback = undefined;
      room.references = new Map();
      room.soundNames = new Map();
      for (const player of room.players) player.lobbyReady = false;
      dispatch(room, { type: "play_again" });
      events.emit.playersChanged(room);
      return { ok: true };
    },

    next(code: string, playerId: string): NextResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      const { phase } = room.game;
      if (phase !== "reveal" && phase !== "results" && phase !== "funny_vote") {
        return { ok: false, code: "INVALID_PHASE" };
      }
      dispatch(room, { type: "next" });
      return { ok: true };
    },

    revealPlayer(code: string, playerId: string, targetId: string): RevealPlayerResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.game.phase !== "reveal") return { ok: false, code: "INVALID_PHASE" };
      if (reachableRevealIndex(room.game, targetId) === null) {
        return { ok: false, code: "INVALID_REVEAL_TARGET" };
      }
      dispatch(room, { type: "reveal_player", playerId: targetId });
      return { ok: true };
    },

    ready(code: string, playerId: string, roundId: string): ReadyResult {
      const room = rooms.get(code);
      if (!room || room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      dispatch(room, { type: "ready", playerId });
      return { ok: true };
    },

    submit(code: string, playerId: string, roundId: string, features: SoundFeatures): SubmitResult {
      const room = rooms.get(code);
      const round = room?.game.round;
      if (!room || round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (room.game.phase !== "imitating") return { ok: false, code: "INVALID_PHASE" };
      if (round.skippedIds.has(playerId)) return { ok: false, code: "PLAYER_SKIPPED" };
      if (round.scores[playerId]) return { ok: true };
      if ((round.chain || round.mystery) && turnPlayerId(room.game) !== playerId) {
        return { ok: false, code: "NOT_YOUR_TURN" };
      }
      const scores = submissionScores(room, round, playerId, features);
      dispatch(room, { type: "submit", playerId, durationMs: features.durationMs, ...scores });
      return { ok: true };
    },

    recordTakeAudio(code: string, roundId: string, playerId: string) {
      const room = rooms.get(code);
      if (room?.game.round?.id !== roundId) return;
      if (room.takeAudio?.roundId !== roundId) room.takeAudio = { roundId, playerIds: new Set() };
      room.takeAudio.playerIds.add(playerId);
    },

    reportPlayback(
      code: string,
      playerId: string,
      roundId: string,
      playedAt: number,
    ): PlaybackResult {
      return recordPlayback(rooms.get(code), playerId, roundId, playedAt);
    },
  };
}
