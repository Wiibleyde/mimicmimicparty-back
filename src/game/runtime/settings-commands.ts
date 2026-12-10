import type { GameModes } from "../modes/game-modes";
import type { Room, RoomSettings } from "./room";
import type { RoomEvents } from "./room-events";
import type { SettingsResult } from "./room-results";

export function createSettingsCommands({
  rooms,
  events,
  modes,
}: {
  rooms: Map<string, Room>;
  events: RoomEvents;
  modes: GameModes;
}) {
  return {
    updateSettings(code: string, playerId: string, patch: Partial<RoomSettings>): SettingsResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
      const { packIds = room.settings.packIds, mode = room.settings.mode } = patch;
      const current = room.settings.packIds;
      const samePacks =
        current.length === packIds.length && current.every((id, i) => id === packIds[i]);
      if (samePacks && mode === room.settings.mode) {
        return { ok: true };
      }
      room.settings = { packIds: [...packIds], mode };
      room.game = { ...room.game, mode: modes[mode], rounds: modes[mode].rounds };
      events.emit.settingsChanged(room);
      return { ok: true };
    },
  };
}
