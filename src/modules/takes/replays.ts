import { bestTakes } from "../../game/core/best-takes";
import type { Room } from "../../game/runtime/room";
import type { createRoomManager } from "../../game/runtime/room-manager";
import { env } from "../../lib/env";
import { limits } from "../../lib/limits";
import { playbackPath } from "../sounds/service";
import { takeUrl } from "./access";

export type ReplayTake = {
  roundId: string;
  roundIndex: number;
  soundId: string | null;
  soundUrl: string | null;
  playerId: string;
  score: number;
  takeUrl: string;
};

export type ReplayControl = {
  roundId: string;
  playerId: string;
  positionMs: number;
  playing: boolean;
};

export type ReplayState = {
  roundId: string;
  playerId: string;
  positionMs: number;
  /** Heure serveur à laquelle `positionMs` est audible, `null` en pause. */
  startAt: number | null;
};

type ReplayResult =
  | { ok: true; room: Room; state: ReplayState }
  | { ok: false; reason: "NOT_HOST" | "NOT_FINISHED" | "UNKNOWN_TAKE" };

type KeptTake = ReplayTake & { mp3: ArrayBuffer };

type Rooms = Pick<
  ReturnType<typeof createRoomManager>,
  "get" | "onPhaseChange" | "onPlayersChange" | "onRoomClosed"
>;

export function createReplays(
  rooms: Rooms,
  audioOf: (code: string, roundId: string, playerId: string) => ArrayBuffer | undefined,
  startDelayMs = env.roundStartDelayMs,
) {
  const kept = new Map<string, KeptTake[]>();
  const consents = new Map<string, Set<string>>();

  const find = (code: string, roundId: string, playerId: string) =>
    kept.get(code)?.find((take) => take.roundId === roundId && take.playerId === playerId);

  function keepOnly(code: string, isKept: (take: KeptTake) => boolean) {
    const takes = kept.get(code);
    if (takes) kept.set(code, takes.filter(isKept));
  }

  function keepBest(room: Room) {
    const { code } = room;
    const { round } = room.game;
    if (!round) return;
    const audio = (playerId: string) => audioOf(code, round.id, playerId);
    const best = bestTakes(
      room.game,
      limits.replayTakesPerRound,
      (id) => consents.get(code)?.has(id) === true && audio(id) !== undefined,
    );
    const takes = best.flatMap(({ playerId, score }) => {
      const mp3 = audio(playerId);
      if (!mp3) return [];
      return {
        roundId: round.id,
        roundIndex: round.index,
        soundId: round.soundId,
        soundUrl: round.soundId ? playbackPath(round.soundId) : null,
        playerId,
        score,
        takeUrl: takeUrl(code, round.id, playerId),
        mp3,
      };
    });
    kept.set(code, [...(kept.get(code) ?? []), ...takes]);
  }

  rooms.onPhaseChange((room) => {
    if (room.game.phase === "results") keepBest(room);
    if (room.game.phase === "lobby") kept.delete(room.code);
  });
  rooms.onPlayersChange(({ code, players }) => {
    const present = (id: string) => players.some((player) => player.id === id);
    keepOnly(code, (take) => present(take.playerId));
    const agreed = consents.get(code);
    if (agreed) for (const id of agreed) if (!present(id)) agreed.delete(id);
  });
  rooms.onRoomClosed((code) => {
    kept.delete(code);
    consents.delete(code);
  });

  return {
    list: (code: string): ReplayTake[] =>
      (kept.get(code) ?? []).map(({ mp3: _mp3, ...take }) => take),

    audio: (code: string, roundId: string, playerId: string) => find(code, roundId, playerId)?.mp3,

    /** Retirer l'accord supprime aussi les prises du joueur déjà conservées. */
    setKeepTakes(code: string, playerId: string, keep: boolean) {
      if (!rooms.get(code)) return;
      const agreed = consents.get(code) ?? new Set();
      consents.set(code, agreed);
      if (keep) {
        agreed.add(playerId);
        return;
      }
      agreed.delete(playerId);
      keepOnly(code, (take) => take.playerId !== playerId);
    },

    control(
      code: string,
      senderId: string,
      { roundId, playerId, positionMs, playing }: ReplayControl,
    ): ReplayResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== senderId) return { ok: false, reason: "NOT_HOST" };
      if (room.game.phase !== "finished") return { ok: false, reason: "NOT_FINISHED" };
      if (!find(code, roundId, playerId)) return { ok: false, reason: "UNKNOWN_TAKE" };
      const startAt = playing ? Date.now() + startDelayMs : null;
      return { ok: true, room, state: { roundId, playerId, positionMs, startAt } };
    },
  };
}
