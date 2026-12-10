import type { Room, RoomSettings } from "./room";
import type { RoomEvents } from "./room-events";
import type { SettingsResult } from "./room-results";

export function createSettingsCommands({
  rooms,
  events,
}: {
  rooms: Map<string, Room>;
  events: RoomEvents;
}) {
  return {
    updateSettings(code: string, playerId: string, { packIds }: RoomSettings): SettingsResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
      const current = room.settings.packIds;
      if (current.length === packIds.length && current.every((id, i) => id === packIds[i])) {
        return { ok: true };
      }
      room.settings = { packIds: [...packIds] };
      events.emit.settingsChanged(room);
      return { ok: true };
    },
  };
}
