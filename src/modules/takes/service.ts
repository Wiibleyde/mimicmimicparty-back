import { type Phase, revealedPlayerId } from "../../game/core/machine";
import { type createRoomManager, type Room, roomManager } from "../../game/runtime/room-manager";
import { AudioError, type TakeDemuxer, transcodeTake, withTempFile } from "../../infra/audio";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import { createTakeStore } from "./store";

const TAKE_DEMUXERS: Record<string, TakeDemuxer> = {
  "audio/webm": "matroska",
  "audio/ogg": "ogg",
  "audio/mp4": "mov",
};

export const TAKE_CONTENT_TYPES = Object.keys(TAKE_DEMUXERS);

const ROUND_OVER_PHASES: Phase[] = ["results", "finished", "lobby"];

export type UploadTakeError =
  | "ROOM_NOT_FOUND"
  | "INVALID_SESSION"
  | "ROUND_NOT_FOUND"
  | "INVALID_PHASE"
  | "UNSUPPORTED_FORMAT"
  | "TAKE_ALREADY_UPLOADED"
  | "INVALID_AUDIO"
  | "SERVER_BUSY";

export type CheckTakeResult =
  | { ok: true; playerId: string }
  | {
      ok: false;
      code: Extract<
        UploadTakeError,
        "ROOM_NOT_FOUND" | "INVALID_SESSION" | "ROUND_NOT_FOUND" | "INVALID_PHASE"
      >;
    };

export type UploadTakeResult = { ok: true; url: string } | { ok: false; code: UploadTakeError };

export type TakeTarget = { code: string; roundId: string; sessionToken: string };

export type UploadTakeInput = TakeTarget & {
  contentType: string | undefined;
  read: () => Promise<ArrayBuffer>;
};

type Rooms = Pick<
  ReturnType<typeof createRoomManager>,
  "get" | "authenticate" | "onPhaseChange" | "onRoomClosed"
>;

export type Transcode = (
  path: string,
  maxDurationMs: number,
  demuxer: TakeDemuxer,
) => Promise<ArrayBuffer>;

export type TakeService = ReturnType<typeof createTakeService>;

export const takeUrl = (code: string, roundId: string, playerId: string) =>
  `/rooms/${code}/rounds/${roundId}/takes/${playerId}.mp3`;

const mediaType = (contentType: string | undefined) =>
  contentType?.split(";")[0]?.trim().toLowerCase() ?? "";

const isRevealed = (room: Room, roundId: string, playerId: string) => {
  const { phase, round } = room.game;
  if (phase !== "reveal" || round?.id !== roundId) return false;
  const position = round.revealOrder.indexOf(playerId);
  return position !== -1 && position <= round.revealIndex;
};

export function createTakeService({
  rooms,
  transcode = transcodeTake,
  maxTranscodes = limits.takeTranscodesMax,
}: {
  rooms: Rooms;
  transcode?: Transcode;
  maxTranscodes?: number;
}) {
  const store = createTakeStore();
  let transcoding = 0;
  rooms.onPhaseChange((room) => {
    if (ROUND_OVER_PHASES.includes(room.game.phase)) store.clear(room.code);
  });
  rooms.onRoomClosed(store.clear);

  async function convert(audio: ArrayBuffer, demuxer: TakeDemuxer): Promise<ArrayBuffer | null> {
    transcoding++;
    try {
      return await withTempFile(new Blob([audio]), (path) =>
        transcode(path, limits.takeMaxDurationMs, demuxer),
      );
    } catch (err) {
      if (!(err instanceof AudioError)) throw err;
      logger.warn({ err }, "Take transcoding failed");
      return null;
    } finally {
      transcoding--;
    }
  }

  function check({ code, roundId, sessionToken }: TakeTarget): CheckTakeResult {
    const room = rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
    const session = rooms.authenticate(code, sessionToken);
    if (!session) return { ok: false, code: "INVALID_SESSION" };
    if (room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
    if (room.game.phase !== "imitating") return { ok: false, code: "INVALID_PHASE" };
    return { ok: true, playerId: session.playerId };
  }

  return {
    check,

    async upload(input: UploadTakeInput): Promise<UploadTakeResult> {
      const checked = check(input);
      if (!checked.ok) return checked;
      const demuxer = TAKE_DEMUXERS[mediaType(input.contentType)];
      if (!demuxer) return { ok: false, code: "UNSUPPORTED_FORMAT" };
      const { code, roundId } = input;
      const { playerId } = checked;
      if (!store.claim(code, roundId, playerId)) {
        return { ok: false, code: "TAKE_ALREADY_UPLOADED" };
      }

      let saved = false;
      try {
        const audio = await input.read();
        if (transcoding >= maxTranscodes) return { ok: false, code: "SERVER_BUSY" };
        const mp3 = await convert(audio, demuxer);
        if (!mp3?.byteLength) return { ok: false, code: "INVALID_AUDIO" };
        saved = store.save(code, roundId, playerId, mp3);
        // Le store a été vidé ou remplacé pendant la conversion : le round est terminé.
        if (!saved) return { ok: false, code: "INVALID_PHASE" };
        return { ok: true, url: takeUrl(code, roundId, playerId) };
      } finally {
        if (!saved) store.release(code, roundId, playerId);
      }
    },

    /** Le MP3 n'est servi qu'en `reveal`, une fois le joueur révélé : rien ne fuit pendant l'imitation. */
    playable(code: string, roundId: string, playerId: string): ArrayBuffer | undefined {
      const room = rooms.get(code);
      if (!room || !isRevealed(room, roundId, playerId)) return undefined;
      return store.get(code, roundId, playerId);
    },

    revealedTakeUrl(room: Room): string | null {
      const { phase, round } = room.game;
      const playerId = round && revealedPlayerId(round);
      if (phase !== "reveal" || !round || !playerId) return null;
      if (!store.get(room.code, round.id, playerId)) return null;
      return takeUrl(room.code, round.id, playerId);
    },
  };
}

export const takeService = createTakeService({ rooms: roomManager });
