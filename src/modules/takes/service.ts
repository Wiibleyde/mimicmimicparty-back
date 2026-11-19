import type { Phase } from "../../game/core/machine";
import { type createRoomManager, roomManager } from "../../game/runtime/room-manager";
import { AudioError, transcodeTake, withTempFile } from "../../infra/audio";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import { createTakeStore } from "./store";

export const TAKE_CONTENT_TYPES = ["audio/webm", "audio/ogg", "audio/mp4"];

const ROUND_OVER_PHASES: Phase[] = ["results", "finished", "lobby"];

export type UploadTakeError =
  | "ROOM_NOT_FOUND"
  | "INVALID_SESSION"
  | "ROUND_NOT_FOUND"
  | "INVALID_PHASE"
  | "UNSUPPORTED_FORMAT"
  | "TAKE_ALREADY_UPLOADED"
  | "INVALID_AUDIO";

export type UploadTakeResult = { ok: true; url: string } | { ok: false; code: UploadTakeError };

export type UploadTakeInput = {
  code: string;
  roundId: string;
  sessionToken: string;
  contentType: string | undefined;
  read: () => Promise<ArrayBuffer>;
};

type Rooms = Pick<
  ReturnType<typeof createRoomManager>,
  "get" | "authenticate" | "onPhaseChange" | "onRoomClosed"
>;

export type TakeService = ReturnType<typeof createTakeService>;

export const takeUrl = (code: string, roundId: string, playerId: string) =>
  `/rooms/${code}/rounds/${roundId}/takes/${playerId}.mp3`;

const mediaType = (contentType: string | undefined) =>
  contentType?.split(";")[0]?.trim().toLowerCase() ?? "";

export function createTakeService({
  rooms,
  transcode = transcodeTake,
}: {
  rooms: Rooms;
  transcode?: (path: string, maxDurationMs: number) => Promise<ArrayBuffer>;
}) {
  const store = createTakeStore();
  rooms.onPhaseChange((room) => {
    if (ROUND_OVER_PHASES.includes(room.game.phase)) store.clear(room.code);
  });
  rooms.onRoomClosed(store.clear);

  async function convert(audio: ArrayBuffer): Promise<ArrayBuffer | null> {
    try {
      return await withTempFile(new Blob([audio]), (path) =>
        transcode(path, limits.takeMaxDurationMs),
      );
    } catch (err) {
      if (!(err instanceof AudioError)) throw err;
      logger.warn({ err }, "Take transcoding failed");
      return null;
    }
  }

  return {
    async upload({
      code,
      roundId,
      sessionToken,
      contentType,
      read,
    }: UploadTakeInput): Promise<UploadTakeResult> {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      const session = rooms.authenticate(code, sessionToken);
      if (!session) return { ok: false, code: "INVALID_SESSION" };
      if (room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (room.game.phase !== "imitating") return { ok: false, code: "INVALID_PHASE" };
      if (!TAKE_CONTENT_TYPES.includes(mediaType(contentType))) {
        return { ok: false, code: "UNSUPPORTED_FORMAT" };
      }
      const { playerId } = session;
      if (!store.claim(code, roundId, playerId))
        return { ok: false, code: "TAKE_ALREADY_UPLOADED" };

      let saved = false;
      try {
        const mp3 = await convert(await read());
        if (!mp3) return { ok: false, code: "INVALID_AUDIO" };
        saved = store.save(code, roundId, playerId, mp3);
        // Le store a été vidé pendant la conversion : le round est terminé.
        if (!saved) return { ok: false, code: "INVALID_PHASE" };
        return { ok: true, url: takeUrl(code, roundId, playerId) };
      } finally {
        if (!saved) store.release(code, roundId, playerId);
      }
    },

    get: store.get,

    has(code: string, roundId: string, playerId: string): boolean {
      return store.get(code, roundId, playerId) !== undefined;
    },
  };
}

export const takeService = createTakeService({ rooms: roomManager });
