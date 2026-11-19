import { errorReporter } from "../../infra/sentry";
import { env } from "../../lib/env";
import { logger } from "../../lib/logger";
import { soundService } from "../../modules/sounds/service";
import {
  type GameEvent,
  type GameMode,
  type GameState,
  initialState,
  transition,
} from "../core/machine";
import { drawSounds, requiredSounds } from "../core/sounds";
import { classicMode } from "../modes/classic";
import type { SoundFeatures } from "../scoring/features";
import { NOT_SUBMITTED, scoreTake } from "../scoring/take";

export const MAX_PLAYERS = 8;
export const CONNECT_TIMEOUT_MS = 30_000;
export const LOADING_TIMEOUT_MS = 15_000;
export const RECONNECT_GRACE_MS = 30_000;

export const PLAYER_COLORS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
export const DEFAULT_PLAYER_COLOR: PlayerColor = "chart-1";

export type Player = {
  id: string;
  nickname: string;
  color: PlayerColor;
  lobbyReady: boolean;
  connected: boolean;
};

export type Room = {
  code: string;
  hostId: string;
  capacity: number;
  players: Player[];
  game: GameState;
  phaseTimer?: ReturnType<typeof setTimeout>;
  playback?: { roundId: string; playedAt: Map<string, number> };
  references: ReadonlyMap<string, SoundFeatures>;
};

export type Session = { code: string; playerId: string };

export type Admission = { room: Room; playerId: string; token: string; sessionToken: string };

export type JoinResult =
  | ({ ok: true } & Admission)
  | { ok: false; code: "ROOM_NOT_FOUND" | "GAME_STARTED" | "ROOM_FULL" | "NICKNAME_TAKEN" };

export type SoundCatalog = {
  activeSoundIds(): Promise<string[]>;
  referenceFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>>;
};

export type StartRefusal =
  | { ok: false; code: "NOT_HOST" | "GAME_ALREADY_STARTED" | "PLAYERS_NOT_READY" }
  | { ok: false; code: "NOT_ENOUGH_SOUNDS"; available: number; required: number };

export type StartResult = { ok: true; room: Room } | StartRefusal;

export type LobbyReadyResult = { ok: true } | { ok: false; code: "GAME_ALREADY_STARTED" };

export type PlayAgainResult = { ok: true } | { ok: false; code: "NOT_HOST" | "INVALID_PHASE" };

export type NextResult = { ok: true } | { ok: false; code: "NOT_HOST" | "INVALID_PHASE" };

export type ReadyResult = { ok: true } | { ok: false; code: "ROUND_NOT_FOUND" };

export type SubmitResult =
  | { ok: true }
  | { ok: false; code: "ROUND_NOT_FOUND" | "INVALID_PHASE" | "PLAYER_SKIPPED" };

export type PlaybackReport = {
  roundId: string;
  startAt: number;
  players: { playerId: string; deltaMs: number }[];
  spreadMs: number;
};

export type PlaybackResult =
  | { ok: true; room: Room; report: PlaybackReport }
  | { ok: false; code: "ROUND_NOT_FOUND" | "PLAYER_SKIPPED" };

export function generateRoomCode(): string {
  return String(10000 + Math.floor(Math.random() * 90000));
}

export function createRoomManager(
  soundCatalog: SoundCatalog,
  {
    generateCode = generateRoomCode,
    connectTimeoutMs = CONNECT_TIMEOUT_MS,
    loadingTimeoutMs = LOADING_TIMEOUT_MS,
    reconnectGraceMs = RECONNECT_GRACE_MS,
    startDelayMs = env.roundStartDelayMs,
    mode = classicMode as GameMode,
    newId = () => crypto.randomUUID(),
    random = Math.random,
  } = {},
) {
  const rooms = new Map<string, Room>();
  const pendingSessions = new Map<string, Session>();
  const sessionTokens = new Map<string, Session>();
  const graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<(room: Room) => void>();
  const phaseListeners = new Set<(room: Room) => void>();
  const progressListeners = new Set<(room: Room) => void>();
  const connectionListeners = new Set<(room: Room, playerId: string, connected: boolean) => void>();
  const closeListeners = new Set<(code: string) => void>();

  function notify(room: Room) {
    for (const listener of listeners) listener(room);
  }

  function dispatch(room: Room, event: GameEvent) {
    const context = { now: Date.now(), newId, loadingTimeoutMs, startDelayMs, random };
    const { state, effects } = transition(room.game, event, context);
    room.game = state;
    // Timer posé avant les listeners : un listener qui échoue ou relance dispatch ne doit pas bloquer la salle.
    for (const effect of effects) {
      if (effect.type !== "schedule") continue;
      clearTimeout(room.phaseTimer);
      room.phaseTimer = setTimeout(() => dispatch(room, effect.event), effect.delayMs);
      room.phaseTimer.unref();
    }
    for (const effect of effects) {
      if (effect.type === "schedule") continue;
      const targets = effect.type === "phase_changed" ? phaseListeners : progressListeners;
      for (const listener of targets) notifySafely(listener, room);
    }
  }

  function notifySafely(listener: (room: Room) => void, room: Room) {
    try {
      listener(room);
    } catch (err) {
      const tags = { roomCode: room.code, phase: room.game.phase };
      logger.error({ err, ...tags }, "Game listener failed");
      errorReporter.capture(err, tags);
    }
  }

  function forgetSession(code: string, playerId?: string) {
    for (const [sessionToken, session] of sessionTokens) {
      if (session.code === code && (playerId === undefined || session.playerId === playerId)) {
        sessionTokens.delete(sessionToken);
      }
    }
  }

  function clearGrace(playerId: string) {
    clearTimeout(graceTimers.get(playerId));
    graceTimers.delete(playerId);
  }

  function leave(code: string, playerId: string) {
    const room = rooms.get(code);
    if (!room) return;
    clearGrace(playerId);
    forgetSession(code, playerId);
    room.players = room.players.filter((p) => p.id !== playerId);
    const [oldestPlayer] = room.players;
    if (!oldestPlayer) {
      clearTimeout(room.phaseTimer);
      rooms.delete(code);
      forgetSession(code);
      for (const listener of closeListeners) listener(code);
      return;
    }
    if (room.hostId === playerId) room.hostId = oldestPlayer.id;
    notify(room);
    dispatch(room, { type: "player_left", playerId });
  }

  function startable(code: string, playerId: string): { ok: true; room: Room } | StartRefusal {
    const room = rooms.get(code);
    if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
    if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
    if (room.players.some((p) => p.id !== room.hostId && !p.lobbyReady)) {
      return { ok: false, code: "PLAYERS_NOT_READY" };
    }
    return { ok: true, room };
  }

  function admit(room: Room, player: Player): Admission {
    room.players.push(player);
    notify(room);
    const token = crypto.randomUUID();
    pendingSessions.set(token, { code: room.code, playerId: player.id });
    const sessionToken = crypto.randomUUID();
    sessionTokens.set(sessionToken, { code: room.code, playerId: player.id });
    setTimeout(() => {
      if (pendingSessions.delete(token)) leave(room.code, player.id);
    }, connectTimeoutMs).unref();
    return { room, playerId: player.id, token, sessionToken };
  }

  return {
    create(nickname: string, color = DEFAULT_PLAYER_COLOR, capacity = MAX_PLAYERS): Admission {
      let code = generateCode();
      while (rooms.has(code)) code = generateCode();
      const host = { id: crypto.randomUUID(), nickname, color, lobbyReady: false, connected: true };
      const room: Room = {
        code,
        hostId: host.id,
        capacity,
        players: [],
        game: initialState(mode),
        references: new Map(),
      };
      rooms.set(code, room);
      return admit(room, host);
    },

    join(code: string, nickname: string, color = DEFAULT_PLAYER_COLOR): JoinResult {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_STARTED" };
      if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
      const lowerNickname = nickname.toLowerCase();
      if (room.players.some((p) => p.nickname.toLowerCase() === lowerNickname)) {
        return { ok: false, code: "NICKNAME_TAKEN" };
      }
      return {
        ok: true,
        ...admit(room, {
          id: crypto.randomUUID(),
          nickname,
          color,
          lobbyReady: false,
          connected: true,
        }),
      };
    },

    connect(token: string): Session | undefined {
      const session = pendingSessions.get(token);
      pendingSessions.delete(token);
      return session;
    },

    disconnect(code: string, playerId: string) {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player?.connected) return;
      player.connected = false;
      clearGrace(playerId);
      const timer = setTimeout(() => leave(code, playerId), reconnectGraceMs);
      timer.unref();
      graceTimers.set(playerId, timer);
      notify(room);
      for (const listener of connectionListeners) listener(room, playerId, false);
    },

    rejoin(code: string, sessionToken: string): Session | undefined {
      const session = sessionTokens.get(sessionToken);
      if (session?.code !== code) return undefined;
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === session.playerId);
      if (!room || !player) return undefined;
      clearGrace(player.id);
      for (const [token, pending] of pendingSessions) {
        if (pending.playerId === player.id) pendingSessions.delete(token);
      }
      if (!player.connected) {
        player.connected = true;
        notify(room);
        for (const listener of connectionListeners) listener(room, player.id, true);
      }
      return session;
    },

    authenticate(code: string, sessionToken: string): Session | undefined {
      const session = sessionTokens.get(sessionToken);
      return session?.code === code ? session : undefined;
    },

    async start(code: string, playerId: string, rounds?: number): Promise<StartResult> {
      const checked = startable(code, playerId);
      if (!checked.ok) return checked;
      const pool = await soundCatalog.activeSoundIds();
      // La salle a pu changer pendant chaque lecture du catalogue (départ, second start_game).
      const afterPool = startable(code, playerId);
      if (!afterPool.ok) return afterPool;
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
      dispatch(room, { type: "start", playerIds, soundIds, rounds: mode.rounds });
      return { ok: true, room };
    },

    setLobbyReady(code: string, playerId: string, ready: boolean): LobbyReadyResult {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player) return { ok: true };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
      if (player.lobbyReady !== ready) {
        player.lobbyReady = ready;
        notify(room);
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
      notify(room);
      return { ok: true };
    },

    next(code: string, playerId: string): NextResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      const { phase } = room.game;
      if (phase !== "reveal" && phase !== "results") return { ok: false, code: "INVALID_PHASE" };
      dispatch(room, { type: "next" });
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
      const reference = round.soundId ? room.references.get(round.soundId) : undefined;
      if (!reference) logger.warn({ roomCode: code, soundId: round.soundId }, "Reference missing");
      const score = reference ? scoreTake(reference, features) : NOT_SUBMITTED;
      dispatch(room, { type: "submit", playerId, durationMs: features.durationMs, score });
      return { ok: true };
    },

    reportPlayback(
      code: string,
      playerId: string,
      roundId: string,
      playedAt: number,
    ): PlaybackResult {
      const room = rooms.get(code);
      const round = room?.game.round;
      if (!room || round?.id !== roundId || round.startAt === undefined) {
        return { ok: false, code: "ROUND_NOT_FOUND" };
      }
      if (round.skippedIds.has(playerId)) return { ok: false, code: "PLAYER_SKIPPED" };
      const { startAt } = round;
      if (room.playback?.roundId !== roundId) room.playback = { roundId, playedAt: new Map() };
      room.playback.playedAt.set(playerId, playedAt);
      const players = [...room.playback.playedAt].map(([id, at]) => ({
        playerId: id,
        deltaMs: at - startAt,
      }));
      const deltas = players.map((p) => p.deltaMs);
      const spreadMs = Math.max(...deltas) - Math.min(...deltas);
      return { ok: true, room, report: { roundId, startAt, players, spreadMs } };
    },

    get(code: string): Room | undefined {
      return rooms.get(code);
    },

    count(): number {
      return rooms.size;
    },

    onPlayersChange(listener: (room: Room) => void) {
      listeners.add(listener);
    },

    onConnectionChange(listener: (room: Room, playerId: string, connected: boolean) => void) {
      connectionListeners.add(listener);
    },

    onPhaseChange(listener: (room: Room) => void) {
      phaseListeners.add(listener);
    },

    onRoomClosed(listener: (code: string) => void) {
      closeListeners.add(listener);
    },

    onReadyProgress(listener: (room: Room) => void) {
      progressListeners.add(listener);
    },

    leave,
  };
}

export const roomManager = createRoomManager(soundService);
