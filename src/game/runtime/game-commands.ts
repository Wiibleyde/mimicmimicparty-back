import { activePlayerId } from "../core/chain-selectors";
import { reachableRevealIndex } from "../core/selectors";
import { drawSounds, requiredSounds } from "../core/sound-draw";
import type { SoundFeatures } from "../scoring/features";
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
  StartOptions,
  StartRefusal,
  StartResult,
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
  function startable(code: string, playerId: string): { ok: true; room: Room } | StartRefusal {
    const room = rooms.get(code);
    if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
    if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
    if (room.players.some((p) => p.id !== room.hostId && !p.lobbyReady)) {
      return { ok: false, code: "PLAYERS_NOT_READY" };
    }
    if (room.players.length < room.game.mode.minPlayers) {
      return { ok: false, code: "NOT_ENOUGH_PLAYERS" };
    }
    return { ok: true, room };
  }

  return {
    async start(
      code: string,
      playerId: string,
      { rounds, advance }: StartOptions = {},
    ): Promise<StartResult> {
      const checked = startable(code, playerId);
      if (!checked.ok) return checked;
      const { settings, hostId, players } = checked.room;
      const hostUserId = players.find((p) => p.id === hostId)?.userId ?? null;
      const packIds = settings.packIds.length > 0 ? settings.packIds : undefined;
      const resolved = await soundCatalog.soundPool(packIds, hostUserId);
      // La salle a pu changer pendant chaque lecture du catalogue (départ, second start_game).
      const afterPool = startable(code, playerId);
      if (!afterPool.ok) return afterPool;
      if (!resolved.ok) return resolved;
      const pool = resolved.soundIds;
      const mode = {
        ...afterPool.room.game.mode,
        rounds: rounds ?? afterPool.room.game.mode.rounds,
      };
      const soundIds = drawSounds(pool, mode, random);
      if (!soundIds) {
        const required = requiredSounds(mode);
        return { ok: false, code: "NOT_ENOUGH_SOUNDS", available: pool.length, required };
      }
      const references = await soundCatalog.referenceFeatures(soundIds);
      const current = startable(code, playerId);
      if (!current.ok) return current;
      const { room } = current;
      room.references = references;
      const playerIds = room.players.map((p) => p.id);
      dispatch(room, { type: "start", playerIds, soundIds, rounds: mode.rounds, advance });
      return { ok: true, room };
    },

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
      if (round.chain && activePlayerId(room.game) !== playerId) {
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
