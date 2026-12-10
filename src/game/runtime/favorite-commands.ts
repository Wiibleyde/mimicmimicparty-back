import { canFavorite } from "../core/favorites";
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
      if (!room || room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (room.game.phase !== "reveal") return { ok: false, code: "INVALID_PHASE" };
      if (!canFavorite(room.game, playerId, targetId)) {
        return { ok: false, code: "INVALID_FAVORITE" };
      }
      dispatch(room, { type: "favorite", playerId, targetId });
      return { ok: true };
    },
  };
}
