import { publishableSources } from "../../game/core/voice-policy";
import type { createRoomManager } from "../../game/runtime/room-manager";
import type { VoiceServer } from "../../infra/livekit";
import { logger } from "../../lib/logger";

/** `sid` distingue deux connexions du même joueur ; `settled` : fin du dernier appel à LiveKit. */
type Participant = { sid: string; settled: Promise<void> };

/** Joueurs connectés au vocal (connus par webhook) et droits que LiveKit doit leur appliquer. */
export function createVoiceParticipants({
  rooms,
  server,
  isMuted,
}: {
  rooms: Pick<ReturnType<typeof createRoomManager>, "get">;
  server: VoiceServer;
  isMuted: (userId: string) => Promise<boolean>;
}) {
  const byRoom = new Map<string, Map<string, Participant>>();

  async function applyRights(code: string, playerId: string) {
    const room = rooms.get(code);
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player || room.settings.voiceChatMode === "off") {
      return server.removeParticipant(code, playerId);
    }
    const allowedSources = () =>
      player.voiceMuted ? [] : publishableSources(room.settings.voiceChatMode, room.game, playerId);
    // La phase a pu changer pendant la lecture de la sanction : relue juste avant l'appel.
    const sanctioned =
      allowedSources().length > 0 && player.userId !== null && (await isMuted(player.userId));
    await server.setPublishSources(code, playerId, sanctioned ? [] : allowedSources());
  }

  // Appels en file par joueur : l'état est relu au moment de l'appel, le dernier envoyé est donc le bon.
  function enforce(code: string, playerId: string, participant: Participant) {
    participant.settled = participant.settled
      .then(() => applyRights(code, playerId))
      .catch((err) => logger.error({ err, roomCode: code, playerId }, "Voice rights not applied"));
  }

  function enforceRoom(code: string) {
    for (const [playerId, participant] of byRoom.get(code) ?? []) {
      enforce(code, playerId, participant);
    }
  }

  return {
    enforceRoom,

    enforceAccount(userId: string) {
      for (const code of byRoom.keys()) {
        if (rooms.get(code)?.players.some((p) => p.userId === userId)) enforceRoom(code);
      }
    },

    joined(code: string, playerId: string, sid: string) {
      const inRoom = byRoom.get(code) ?? new Map<string, Participant>();
      byRoom.set(code, inRoom);
      const settled = inRoom.get(playerId)?.settled ?? Promise.resolve();
      const participant = { sid, settled };
      inRoom.set(playerId, participant);
      enforce(code, playerId, participant);
    },

    left(code: string, playerId: string, sid: string) {
      const inRoom = byRoom.get(code);
      if (inRoom?.get(playerId)?.sid !== sid) return;
      inRoom.delete(playerId);
      if (inRoom.size === 0) byRoom.delete(code);
    },

    close(code: string) {
      if (!byRoom.delete(code)) return;
      server
        .closeRoom(code)
        .catch((err) => logger.error({ err, roomCode: code }, "Voice room not closed"));
    },
  };
}
