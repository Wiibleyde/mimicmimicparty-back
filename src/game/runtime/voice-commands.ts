import type { Room } from "./room";
import type { RoomEvents } from "./room-events";

export function createVoiceCommands({
  rooms,
  events,
}: {
  rooms: Map<string, Room>;
  events: RoomEvents;
}) {
  return {
    /** Renvoie `false` si rien n'a changé. */
    setVoiceMuted(code: string, playerId: string, muted: boolean): boolean {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player || player.voiceMuted === muted) return false;
      player.voiceMuted = muted;
      events.emit.playersChanged(room);
      return true;
    },

    setCameraOn(code: string, playerId: string, on: boolean) {
      const room = rooms.get(code);
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player || player.cameraOn === on) return;
      player.cameraOn = on;
      events.emit.playersChanged(room);
    },
  };
}
