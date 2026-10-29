import { env } from "../../lib/env";

export const MAX_PLAYERS = 8;
export const CONNECT_TIMEOUT_MS = 30_000;
export const LOADING_TIMEOUT_MS = 15_000;

export const PLAYER_COLORS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
export const DEFAULT_PLAYER_COLOR: PlayerColor = "chart-1";

export type Player = { id: string; nickname: string; color: PlayerColor; lobbyReady: boolean };

export type Round = {
  id: string;
  readyIds: Set<string>;
  startAt?: number;
  playedAt: Map<string, number>;
  loadingTimeout?: ReturnType<typeof setTimeout>;
};

export type Room = {
  code: string;
  hostId: string;
  capacity: number;
  players: Player[];
  started: boolean;
  round?: Round;
};

export type Session = { code: string; playerId: string };

export type Admission = { room: Room; playerId: string; token: string };

export type JoinResult =
  | ({ ok: true } & Admission)
  | { ok: false; code: "ROOM_NOT_FOUND" | "GAME_STARTED" | "ROOM_FULL" | "NICKNAME_TAKEN" };

export type StartResult =
  | { ok: true; room: Room }
  | { ok: false; code: "NOT_HOST" | "GAME_ALREADY_STARTED" | "PLAYERS_NOT_READY" };

export type LobbyReadyResult = { ok: true } | { ok: false; code: "GAME_ALREADY_STARTED" };

export type ReadyResult = { ok: true } | { ok: false; code: "ROUND_NOT_FOUND" };

export type PlaybackReport = {
  roundId: string;
  startAt: number;
  players: { playerId: string; deltaMs: number }[];
  spreadMs: number;
};

export type PlaybackResult =
  | { ok: true; room: Room; report: PlaybackReport }
  | { ok: false; code: "ROUND_NOT_FOUND" };

export function generateRoomCode(): string {
  return String(10000 + Math.floor(Math.random() * 90000));
}

export function createRoomManager({
  generateCode = generateRoomCode,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
  loadingTimeoutMs = LOADING_TIMEOUT_MS,
  startDelayMs = env.roundStartDelayMs,
} = {}) {
  const rooms = new Map<string, Room>();
  const pendingSessions = new Map<string, Session>();
  const listeners = new Set<(room: Room) => void>();
  const roundListeners = new Set<(room: Room, round: Round) => void>();

  function notify(room: Room) {
    for (const listener of listeners) listener(room);
  }

  function notifyRound(room: Room, round: Round) {
    for (const listener of roundListeners) listener(room, round);
  }

  function startRound(room: Room, round: Round) {
    round.startAt = Date.now() + startDelayMs;
    clearTimeout(round.loadingTimeout);
    notifyRound(room, round);
  }

  function updateReadiness(room: Room, round: Round) {
    if (round.readyIds.size >= room.players.length) startRound(room, round);
    else notifyRound(room, round);
  }

  function leave(code: string, playerId: string) {
    const room = rooms.get(code);
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== playerId);
    const [oldestPlayer] = room.players;
    if (!oldestPlayer) {
      clearTimeout(room.round?.loadingTimeout);
      rooms.delete(code);
      return;
    }
    if (room.hostId === playerId) room.hostId = oldestPlayer.id;
    notify(room);
    const { round } = room;
    if (round && round.startAt === undefined) {
      round.readyIds.delete(playerId);
      updateReadiness(room, round);
    }
  }

  function admit(room: Room, player: Player): Admission {
    room.players.push(player);
    notify(room);
    const token = crypto.randomUUID();
    pendingSessions.set(token, { code: room.code, playerId: player.id });
    setTimeout(() => {
      if (pendingSessions.delete(token)) leave(room.code, player.id);
    }, connectTimeoutMs).unref();
    return { room, playerId: player.id, token };
  }

  return {
    create(nickname: string, color = DEFAULT_PLAYER_COLOR, capacity = MAX_PLAYERS): Admission {
      let code = generateCode();
      while (rooms.has(code)) code = generateCode();
      const host = { id: crypto.randomUUID(), nickname, color, lobbyReady: false };
      const room: Room = { code, hostId: host.id, capacity, players: [], started: false };
      rooms.set(code, room);
      return admit(room, host);
    },

    join(code: string, nickname: string, color = DEFAULT_PLAYER_COLOR): JoinResult {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (room.started) return { ok: false, code: "GAME_STARTED" };
      if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
      const lowerNickname = nickname.toLowerCase();
      if (room.players.some((p) => p.nickname.toLowerCase() === lowerNickname)) {
        return { ok: false, code: "NICKNAME_TAKEN" };
      }
      return {
        ok: true,
        ...admit(room, { id: crypto.randomUUID(), nickname, color, lobbyReady: false }),
      };
    },

    connect(token: string): Session | undefined {
      const session = pendingSessions.get(token);
      pendingSessions.delete(token);
      return session;
    },

    start(code: string, playerId: string): StartResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.started) return { ok: false, code: "GAME_ALREADY_STARTED" };
      if (room.players.some((p) => p.id !== room.hostId && !p.lobbyReady)) {
        return { ok: false, code: "PLAYERS_NOT_READY" };
      }
      room.started = true;
      const round: Round = {
        id: crypto.randomUUID(),
        readyIds: new Set(),
        playedAt: new Map(),
      };
      round.loadingTimeout = setTimeout(() => startRound(room, round), loadingTimeoutMs);
      round.loadingTimeout.unref();
      room.round = round;
      return { ok: true, room };
    },

    setLobbyReady(code: string, playerId: string, ready: boolean): LobbyReadyResult {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player) return { ok: true };
      if (room.started) return { ok: false, code: "GAME_ALREADY_STARTED" };
      if (player.lobbyReady !== ready) {
        player.lobbyReady = ready;
        notify(room);
      }
      return { ok: true };
    },

    ready(code: string, playerId: string, roundId: string): ReadyResult {
      const room = rooms.get(code);
      const round = room?.round;
      if (!room || !round || round.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (round.startAt !== undefined || round.readyIds.has(playerId)) return { ok: true };
      round.readyIds.add(playerId);
      updateReadiness(room, round);
      return { ok: true };
    },

    reportPlayback(
      code: string,
      playerId: string,
      roundId: string,
      playedAt: number,
    ): PlaybackResult {
      const room = rooms.get(code);
      const round = room?.round;
      if (!room || round?.id !== roundId || round.startAt === undefined) {
        return { ok: false, code: "ROUND_NOT_FOUND" };
      }
      const { startAt } = round;
      round.playedAt.set(playerId, playedAt);
      const players = [...round.playedAt].map(([id, at]) => ({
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

    onRoundChange(listener: (room: Room, round: Round) => void) {
      roundListeners.add(listener);
    },

    leave,
  };
}

export const roomManager = createRoomManager();
