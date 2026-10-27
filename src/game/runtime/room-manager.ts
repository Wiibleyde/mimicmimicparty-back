export const MAX_PLAYERS = 8;
export const CONNECT_TIMEOUT_MS = 30_000;

export type Player = { id: string; nickname: string };

export type Room = {
  code: string;
  hostId: string;
  capacity: number;
  players: Player[];
  started: boolean;
};

export type Session = { code: string; playerId: string };

export type Admission = { room: Room; playerId: string; token: string };

export type JoinResult =
  | ({ ok: true } & Admission)
  | { ok: false; code: "ROOM_NOT_FOUND" | "GAME_STARTED" | "ROOM_FULL" | "NICKNAME_TAKEN" };

export type StartResult =
  | { ok: true; room: Room }
  | { ok: false; code: "NOT_HOST" | "GAME_ALREADY_STARTED" };

export function generateRoomCode(): string {
  return String(10000 + Math.floor(Math.random() * 90000));
}

export function createRoomManager({
  generateCode = generateRoomCode,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
} = {}) {
  const rooms = new Map<string, Room>();
  const pendingSessions = new Map<string, Session>();
  const listeners = new Set<(room: Room) => void>();

  function notify(room: Room) {
    for (const listener of listeners) listener(room);
  }

  function leave(code: string, playerId: string) {
    const room = rooms.get(code);
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== playerId);
    const [oldestPlayer] = room.players;
    if (!oldestPlayer) {
      rooms.delete(code);
      return;
    }
    if (room.hostId === playerId) room.hostId = oldestPlayer.id;
    notify(room);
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
    create(nickname: string, capacity = MAX_PLAYERS): Admission {
      let code = generateCode();
      while (rooms.has(code)) code = generateCode();
      const host = { id: crypto.randomUUID(), nickname };
      const room: Room = { code, hostId: host.id, capacity, players: [], started: false };
      rooms.set(code, room);
      return admit(room, host);
    },

    join(code: string, nickname: string): JoinResult {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (room.started) return { ok: false, code: "GAME_STARTED" };
      if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
      const lowerNickname = nickname.toLowerCase();
      if (room.players.some((p) => p.nickname.toLowerCase() === lowerNickname)) {
        return { ok: false, code: "NICKNAME_TAKEN" };
      }
      return { ok: true, ...admit(room, { id: crypto.randomUUID(), nickname }) };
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
      room.started = true;
      return { ok: true, room };
    },

    get(code: string): Room | undefined {
      return rooms.get(code);
    },

    onPlayersChange(listener: (room: Room) => void) {
      listeners.add(listener);
    },

    leave,
  };
}

export const roomManager = createRoomManager();
