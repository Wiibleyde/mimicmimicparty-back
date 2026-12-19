import { chainSourceId } from "../../game/core/chain-selectors";
import { turnPlayerId } from "../../game/core/mystery-selectors";
import { revealedPlayerId } from "../../game/core/selectors";
import type { Phase } from "../../game/core/types";
import type { Room } from "../../game/runtime/room";
import type { createRoomManager } from "../../game/runtime/room-manager";
import { type TakeDemuxer, transcodeTake } from "../../infra/audio";
import { FfmpegError, withTempFile } from "../../infra/ffmpeg";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import { moderationService } from "../moderation/service";
import { roomManager } from "../rooms/manager";
import { isChainSource, isMysteryTake, isRevealed, takeUrl } from "./access";
import { takeDemuxer } from "./formats";
import { createReplays } from "./replays";
import { createTakeStore } from "./store";
import type {
  CheckTakeResult,
  TakeTarget,
  Transcode,
  UploadTakeInput,
  UploadTakeResult,
} from "./types";

const ROUND_OVER_PHASES: Phase[] = ["results", "finished", "lobby"];

type Rooms = Pick<
  ReturnType<typeof createRoomManager>,
  "get" | "authenticate" | "onPhaseChange" | "onPlayersChange" | "onRoomClosed" | "recordTakeAudio"
>;

export type TakeService = ReturnType<typeof createTakeService>;

export function createTakeService({
  rooms,
  transcode = transcodeTake,
  maxTranscodes = limits.takeTranscodesMax,
  isMuted = (userId) => moderationService.isMuted(userId),
}: {
  rooms: Rooms;
  transcode?: Transcode;
  maxTranscodes?: number;
  isMuted?: (userId: string) => Promise<boolean>;
}) {
  const store = createTakeStore();
  // Abonné avant le nettoyage ci-dessous : il lit les prises du round avant leur suppression.
  const replays = createReplays(rooms, store.get);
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
      if (!(err instanceof FfmpegError)) throw err;
      logger.warn({ err }, "Take transcoding failed");
      return null;
    } finally {
      transcoding--;
    }
  }

  function storedTakeUrl(
    room: Room,
    playerId: string,
    allowed: (room: Room, roundId: string, playerId: string) => boolean,
  ): string | null {
    const roundId = room.game.round?.id;
    if (!roundId || !allowed(room, roundId, playerId)) return null;
    return store.get(room.code, roundId, playerId) ? takeUrl(room.code, roundId, playerId) : null;
  }

  function check({ code, roundId, sessionToken }: TakeTarget): CheckTakeResult {
    const room = rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
    const session = rooms.authenticate(code, sessionToken);
    if (!session) return { ok: false, code: "INVALID_SESSION" };
    if (room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
    if (room.game.phase !== "imitating") return { ok: false, code: "INVALID_PHASE" };
    const { round } = room.game;
    if ((round?.chain || round?.mystery) && turnPlayerId(room.game) !== session.playerId) {
      return { ok: false, code: "INVALID_PHASE" };
    }
    return { ok: true, playerId: session.playerId };
  }

  return {
    check,
    replays,

    async upload(input: UploadTakeInput): Promise<UploadTakeResult> {
      const checked = check(input);
      if (!checked.ok) return checked;
      const demuxer = takeDemuxer(input.contentType);
      if (!demuxer) return { ok: false, code: "UNSUPPORTED_FORMAT" };
      const { code, roundId } = input;
      const { playerId } = checked;
      const userId = rooms.get(code)?.players.find((p) => p.id === playerId)?.userId;
      if (userId && (await isMuted(userId))) return { ok: false, code: "ACCOUNT_MUTED" };
      // La salle a pu fermer ou changer de round pendant la lecture du compte.
      const current = check(input);
      if (!current.ok) return current;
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
        rooms.recordTakeAudio(code, roundId, playerId);
        return { ok: true, url: takeUrl(code, roundId, playerId) };
      } finally {
        if (!saved) store.release(code, roundId, playerId);
      }
    },

    /** MP3 servi au reveal, au maillon suivant de la chaîne, aux devineurs ou pendant le vote du public : jamais pendant l'imitation. */
    playable(code: string, roundId: string, playerId: string): ArrayBuffer | undefined {
      const room = rooms.get(code);
      if (!room) return undefined;
      const allowed = [isRevealed, isChainSource, isMysteryTake];
      if (!allowed.some((rule) => rule(room, roundId, playerId))) {
        return replays.audio(code, roundId, playerId);
      }
      return store.get(code, roundId, playerId);
    },

    recording(code: string, roundId: string, playerId: string): ArrayBuffer | undefined {
      return store.get(code, roundId, playerId) ?? replays.audio(code, roundId, playerId);
    },

    revealedTakeUrl(room: Room): string | null {
      const playerId = room.game.round && revealedPlayerId(room.game.round);
      return playerId ? storedTakeUrl(room, playerId, isRevealed) : null;
    },

    revealedTakeUrlOf(room: Room, playerId: string): string | null {
      return storedTakeUrl(room, playerId, isRevealed);
    },

    mysteryTakeUrl(room: Room): string | null {
      const playerId = room.game.round?.mystery?.imitatorId;
      return playerId ? storedTakeUrl(room, playerId, isMysteryTake) : null;
    },

    sourceTakeUrl(room: Room): string | null {
      const playerId = room.game.round && chainSourceId(room.game.round);
      return playerId ? storedTakeUrl(room, playerId, isChainSource) : null;
    },
  };
}

export const takeService = createTakeService({ rooms: roomManager });
