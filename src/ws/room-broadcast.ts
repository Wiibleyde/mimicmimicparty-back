import { logger } from "../lib/logger";
import { roomManager } from "../modules/rooms/manager";
import { phaseMessages, playersUpdated, readyProgress, settingsUpdated } from "./room-messages";
import { broadcast, sendTo } from "./sockets";

export function forwardRoomEvents() {
  roomManager.onPlayersChange((room) => broadcast(room, playersUpdated(room)));
  roomManager.onSettingsChange((room) => broadcast(room, settingsUpdated(room)));
  roomManager.onConnectionChange((room, playerId, connected) => {
    const type = connected ? "player_reconnected" : "player_disconnected";
    broadcast(room, { type, payload: { playerId } });
  });
  roomManager.onPhaseChange((room) => {
    logger.info({ roomCode: room.code, phase: room.game.phase }, "Game phase changed");
    for (const { id } of room.players) {
      for (const message of phaseMessages(room, id)) sendTo(id, message);
    }
  });
  roomManager.onReadyProgress((room) => {
    const progress = readyProgress(room);
    if (progress) broadcast(room, progress);
  });
}
