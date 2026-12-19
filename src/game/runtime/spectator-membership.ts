import { limits } from "../../lib/limits";
import type { Room, Spectator } from "./room";
import type { RoomEvents } from "./room-events";
import type { WatchResult } from "./room-results";

export const isWatchable = (room: Room) => room.game.mode.id === "public_vote";

export const connectedSpectators = (room: Room) =>
  [...room.spectators.values()].filter((s) => s.connected).length;

/** Une session déconnectée n'est oubliée que pour faire de la place : revenir ne donne pas un second vote. */
function makeRoomForSpectator({ spectators }: Room): boolean {
  if (spectators.size < limits.spectatorsMax) return true;
  for (const [sessionToken, { connected }] of spectators) {
    if (!connected) return spectators.delete(sessionToken);
  }
  return false;
}

export function createSpectatorMembership({
  rooms,
  events,
}: {
  rooms: Map<string, Room>;
  events: RoomEvents;
}) {
  return {
    watch(code: string, nickname: string | null = null): WatchResult {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (!isWatchable(room)) return { ok: false, code: "NOT_WATCHABLE" };
      if (!makeRoomForSpectator(room)) return { ok: false, code: "SPECTATORS_FULL" };
      const spectator = { id: crypto.randomUUID(), nickname, connected: false };
      const sessionToken = crypto.randomUUID();
      room.spectators.set(sessionToken, spectator);
      return { ok: true, spectator, sessionToken };
    },

    connectSpectator(code: string, sessionToken: string): Spectator | undefined {
      const room = rooms.get(code);
      const spectator = room?.spectators.get(sessionToken);
      if (!room || !spectator) return undefined;
      if (!spectator.connected) {
        spectator.connected = true;
        events.emit.spectatorsChanged(room);
      }
      return spectator;
    },

    disconnectSpectator(code: string, spectatorId: string) {
      const room = rooms.get(code);
      const spectator = [...(room?.spectators.values() ?? [])].find((s) => s.id === spectatorId);
      if (!room || !spectator?.connected) return;
      spectator.connected = false;
      events.emit.spectatorsChanged(room);
    },
  };
}
