import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { audiencePhaseMessages, audiencePlayers, spectatorsUpdated } from "./audience-messages";
import { audienceSockets, broadcastAudience } from "./audience-sockets";
import { settingsUpdated } from "./room-messages";
import { broadcast, sendError } from "./sockets";
import { throttleByRoom } from "./throttle-by-room";
import { voteUpdate } from "./vote-messages";

export function forwardAudienceEvents(closeCode: number) {
  roomManager.onPlayersChange((room) => broadcastAudience(room, audiencePlayers(room)));
  roomManager.onSettingsChange((room) => {
    broadcastAudience(room, settingsUpdated(room));
    for (const message of audiencePhaseMessages(room)) broadcastAudience(room, message);
  });
  roomManager.onPhaseChange((room) => {
    for (const message of audiencePhaseMessages(room)) broadcastAudience(room, message);
  });
  roomManager.onSpectatorsChange(
    throttleByRoom(limits.spectatorCountIntervalMs, (room) => {
      const message = spectatorsUpdated(room);
      broadcast(room, message);
      broadcastAudience(room, message);
    }),
  );
  roomManager.onVotesChange(
    throttleByRoom(limits.voteUpdateIntervalMs, (room) => {
      const message = voteUpdate(room);
      if (!message) return;
      broadcast(room, message);
      broadcastAudience(room, message);
    }),
  );
  roomManager.onRoomClosed((code) => {
    for (const ws of audienceSockets(code)) {
      sendError(ws, "INVALID_SESSION", "La salle est fermée");
      ws.close(closeCode, "Room closed");
    }
  });
}
