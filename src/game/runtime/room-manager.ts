export const MAX_PLAYERS = 8;

export type Player = { id: string; nickname: string };

export type Room = { code: string; capacity: number; players: Player[] };

export type JoinResult =
  | { ok: true; room: Room }
  | { ok: false; code: "ROOM_NOT_FOUND" | "ROOM_FULL" | "NICKNAME_TAKEN" };

export function createRoomManager() {
  const rooms = new Map<string, Room>();

  return {
    create(code: string, capacity = MAX_PLAYERS): Room {
      const room: Room = { code, capacity, players: [] };
      rooms.set(code, room);
      return room;
    },

    join(code: string, player: Player): JoinResult {
      const room = rooms.get(code.toUpperCase());
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
      const nickname = player.nickname.toLowerCase();
      if (room.players.some((p) => p.nickname.toLowerCase() === nickname)) {
        return { ok: false, code: "NICKNAME_TAKEN" };
      }
      room.players.push(player);
      return { ok: true, room };
    },

    leave(code: string, playerId: string) {
      const room = rooms.get(code);
      if (room) room.players = room.players.filter((p) => p.id !== playerId);
    },
  };
}

export const roomManager = createRoomManager();
