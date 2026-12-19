import type { createRoomManager } from "../../game/runtime/room-manager";
import { type VoiceServer, voiceServer } from "../../infra/livekit";
import { logger } from "../../lib/logger";
import { type ModerationEvents, moderationEvents } from "../moderation/events";
import { moderationService } from "../moderation/service";
import { roomManager } from "../rooms/manager";
import { createVoiceParticipants } from "./participants";

type Rooms = Pick<
  ReturnType<typeof createRoomManager>,
  "get" | "authenticate" | "onPlayersChange" | "onRoomClosed"
>;

export type VoiceTokenResult =
  | { ok: true; url: string; token: string }
  | { ok: false; code: "INVALID_SESSION" | "ACCOUNT_MUTED" | "VOICE_UNAVAILABLE" };

export type VoiceService = ReturnType<typeof createVoiceService>;

export function createVoiceService({
  rooms,
  server,
  isMuted = (userId) => moderationService.isMuted(userId),
  sanctions = moderationEvents,
}: {
  rooms: Rooms;
  server: VoiceServer | undefined;
  isMuted?: (userId: string) => Promise<boolean>;
  sanctions?: Pick<ModerationEvents, "onSanctioned">;
}) {
  const participants = server && createVoiceParticipants({ rooms, server, isMuted });

  if (participants) {
    rooms.onPlayersChange((room) => participants.enforceRoom(room.code));
    rooms.onRoomClosed(participants.close);
    sanctions.onSanctioned(({ userId, type }) => {
      if (type === "MUTE") participants.enforceAccount(userId);
    });
  }

  function playerOf(code: string, sessionToken: string) {
    const session = rooms.authenticate(code, sessionToken);
    return rooms.get(code)?.players.find((p) => p.id === session?.playerId);
  }

  return {
    available: server !== undefined,

    async token(code: string, sessionToken: string): Promise<VoiceTokenResult> {
      if (!server) return { ok: false, code: "VOICE_UNAVAILABLE" };
      const player = playerOf(code, sessionToken);
      if (!player) return { ok: false, code: "INVALID_SESSION" };
      if (player.userId && (await isMuted(player.userId))) {
        return { ok: false, code: "ACCOUNT_MUTED" };
      }
      try {
        await server.openRoom(code);
      } catch (err) {
        logger.error({ err, roomCode: code }, "Voice room creation failed");
        return { ok: false, code: "VOICE_UNAVAILABLE" };
      }
      // Le joueur a pu partir pendant les appels ci-dessus.
      if (!playerOf(code, sessionToken)) return { ok: false, code: "INVALID_SESSION" };
      return { ok: true, url: server.url, token: await server.joinToken(code, player.id) };
    },

    /** Renvoie `false` si l'événement n'est pas signé par LiveKit. */
    async receiveWebhook(body: string, authorization: string | undefined): Promise<boolean> {
      if (!server || !participants) return false;
      let event: Awaited<ReturnType<VoiceServer["readWebhook"]>>;
      try {
        event = await server.readWebhook(body, authorization);
      } catch (err) {
        logger.warn({ err }, "Voice webhook refused");
        return false;
      }
      const { room, participant } = event;
      if (!room || !participant) return true;
      if (event.event === "participant_joined") {
        participants.joined(room.name, participant.identity, participant.sid);
      } else if (event.event === "participant_left") {
        participants.left(room.name, participant.identity, participant.sid);
      }
      return true;
    },
  };
}

export const voiceService = createVoiceService({ rooms: roomManager, server: voiceServer });
