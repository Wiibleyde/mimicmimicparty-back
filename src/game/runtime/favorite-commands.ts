import { canFavorite } from "../core/favorites";
import { canVoteFunniest } from "../core/titles";
import type { Room } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { FavoriteResult } from "./room-results";

export function createFavoriteCommands({
  rooms,
  dispatch,
}: {
  rooms: Map<string, Room>;
  dispatch: Dispatch;
}) {
  return {
    favorite(code: string, playerId: string, roundId: string, targetId: string): FavoriteResult {
      const room = rooms.get(code);
      if (!room || room.game.round?.id !== roundId) return { ok: false, reason: "UNKNOWN_ROUND" };
      const { phase } = room.game;
      if (phase === "funny_vote") {
        if (!canVoteFunniest(room.game, playerId, targetId)) {
          return { ok: false, reason: "INVALID_FUNNY_TARGET" };
        }
        dispatch(room, { type: "funny_vote", playerId, targetId });
        return { ok: true };
      }
      if (phase !== "reveal") return { ok: false, reason: "VOTE_CLOSED" };
      if (!canFavorite(room.game, playerId, targetId))
        return { ok: false, reason: "INVALID_TARGET" };
      dispatch(room, { type: "favorite", playerId, targetId });
      return { ok: true };
    },
  };
}
