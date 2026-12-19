import { initialState } from "../core/machine";
import type { GameMode } from "../core/types";
import { nicknameKey } from "./nickname";
import {
  type Admission,
  DEFAULT_PLAYER_COLOR,
  PLAYER_COLORS,
  type Player,
  type PlayerAccount,
  type PlayerColor,
  type Room,
  type Session,
} from "./room";
import type { Dispatch } from "./room-dispatch";
import type { RoomEvents } from "./room-events";
import type { JoinableRoomResult, JoinResult } from "./room-results";
import type { SessionRegistry } from "./session-registry";

const MAX_PLAYERS: number = PLAYER_COLORS.length;
const ROOM_CODE_MIN = 10_000;
const ROOM_CODE_SPAN = 90_000;

export function generateRoomCode(): string {
  return String(ROOM_CODE_MIN + Math.floor(Math.random() * ROOM_CODE_SPAN));
}

function firstFreeColor(room: Room): PlayerColor {
  const taken = new Set(room.players.map((p) => p.color));
  return PLAYER_COLORS.find((color) => !taken.has(color)) ?? DEFAULT_PLAYER_COLOR;
}

type MembershipSettings = {
  generateCode: () => string;
  connectTimeoutMs: number;
  reconnectGraceMs: number;
  mode: GameMode;
};

export type MembershipDeps = {
  rooms: Map<string, Room>;
  events: RoomEvents;
  sessions: SessionRegistry;
  dispatch: Dispatch;
  settings: MembershipSettings;
};

type CreateOptions = { capacity?: number; account?: PlayerAccount };

const newPlayer = (nickname: string, color: PlayerColor, account?: PlayerAccount): Player => ({
  id: crypto.randomUUID(),
  nickname,
  color,
  userId: account?.userId ?? null,
  avatarUrl: account?.avatarUrl ?? null,
  lobbyReady: false,
  connected: true,
  voiceMuted: false,
  cameraOn: false,
});

export function createRoomMembership({
  rooms,
  events,
  sessions,
  dispatch,
  settings,
}: MembershipDeps) {
  const { generateCode, connectTimeoutMs, reconnectGraceMs, mode } = settings;
  const graceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function clearGrace(playerId: string) {
    clearTimeout(graceTimers.get(playerId));
    graceTimers.delete(playerId);
  }

  function leave(code: string, playerId: string) {
    const room = rooms.get(code);
    if (!room) return;
    clearGrace(playerId);
    sessions.forget(code, playerId);
    room.players = room.players.filter((p) => p.id !== playerId);
    const [oldestPlayer] = room.players;
    if (!oldestPlayer) {
      clearTimeout(room.phaseTimer);
      rooms.delete(code);
      sessions.forget(code);
      events.emit.roomClosed(code);
      return;
    }
    if (room.hostId === playerId) room.hostId = oldestPlayer.id;
    events.emit.playersChanged(room);
    dispatch(room, { type: "player_left", playerId });
  }

  function admit(room: Room, player: Player): Admission {
    room.players.push(player);
    events.emit.playersChanged(room);
    const session = { code: room.code, playerId: player.id };
    const { token, sessionToken } = sessions.issue(session);
    setTimeout(() => {
      if (sessions.expire(token)) leave(room.code, player.id);
    }, connectTimeoutMs).unref();
    return { room, playerId: player.id, token, sessionToken };
  }

  function findJoinable(code: string): JoinableRoomResult {
    const room = rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
    if (room.game.phase !== "lobby") return { ok: false, code: "GAME_STARTED" };
    if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
    return { ok: true, room };
  }

  return {
    create(
      nickname: string,
      color = DEFAULT_PLAYER_COLOR,
      { capacity = MAX_PLAYERS, account }: CreateOptions = {},
    ): Admission {
      let code = generateCode();
      while (rooms.has(code)) code = generateCode();
      const host = newPlayer(nickname, color, account);
      const room: Room = {
        code,
        hostId: host.id,
        capacity,
        players: [],
        spectators: new Map(),
        overlay: { token: crypto.randomUUID(), connectedIds: new Set() },
        settings: { packIds: [], mode: mode.id, voiceChatMode: "between_rounds" },
        game: initialState(mode),
        references: new Map(),
        soundNames: new Map(),
      };
      rooms.set(code, room);
      return admit(room, host);
    },

    findJoinable,

    join(code: string, nickname: string, color?: PlayerColor, account?: PlayerAccount): JoinResult {
      const joinable = findJoinable(code);
      if (!joinable.ok) return joinable;
      const { room } = joinable;
      if (account && room.players.some((p) => p.userId === account.userId)) {
        return { ok: false, code: "ALREADY_IN_ROOM" };
      }
      const key = nicknameKey(nickname);
      if (room.players.some((p) => nicknameKey(p.nickname) === key)) {
        return { ok: false, code: "NICKNAME_TAKEN" };
      }
      if (color && room.players.some((p) => p.color === color)) {
        return { ok: false, code: "COLOR_TAKEN" };
      }
      const player = newPlayer(nickname, color ?? firstFreeColor(room), account);
      return { ok: true, ...admit(room, player) };
    },

    connect(token: string): Session | undefined {
      return sessions.consume(token);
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
      events.emit.playersChanged(room);
      events.emit.connectionChanged(room, playerId, false);
    },

    rejoin(code: string, sessionToken: string): Session | undefined {
      const session = sessions.resume(code, sessionToken);
      if (!session) return undefined;
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === session.playerId);
      if (!room || !player) return undefined;
      clearGrace(player.id);
      sessions.dropPending(player.id);
      if (!player.connected) {
        player.connected = true;
        events.emit.playersChanged(room);
        events.emit.connectionChanged(room, player.id, true);
      }
      return session;
    },

    authenticate(code: string, sessionToken: string): Session | undefined {
      return sessions.resume(code, sessionToken);
    },

    leave,

    /** Retire un compte de toutes ses salles, et renvoie les ids de joueur qu'il y occupait. */
    leaveAccount(userId: string): string[] {
      const left: string[] = [];
      for (const room of [...rooms.values()]) {
        const player = room.players.find((p) => p.userId === userId);
        if (!player) continue;
        leave(room.code, player.id);
        left.push(player.id);
      }
      return left;
    },
  };
}
