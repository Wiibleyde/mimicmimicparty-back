import { initialState } from "../core/machine";
import type { GameModes } from "../modes/game-modes";
import type { Room, RoomSettings } from "./room";
import type { RoomEvents } from "./room-events";
import type { SettingsResult } from "./room-results";

const samePacks = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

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
    updateSettings(code: string, playerId: string, changes: Partial<RoomSettings>): SettingsResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
      const modeId = changes.mode !== room.settings.mode ? changes.mode : undefined;
      const mode = modeId && modes[modeId];
      if (modeId && !mode) return { ok: false, code: "MODE_UNAVAILABLE" };
      const packIds = changes.packIds ?? room.settings.packIds;
      const voiceChatMode = changes.voiceChatMode ?? room.settings.voiceChatMode;
      const unchanged =
        samePacks(packIds, room.settings.packIds) && voiceChatMode === room.settings.voiceChatMode;
      if (!mode && unchanged) return { ok: true };
      if (mode) room.game = initialState(mode);
      room.settings = { packIds: [...packIds], mode: room.game.mode.id, voiceChatMode };
      events.emit.settingsChanged(room);
      return { ok: true };
    },
  };
}
