import type { Room } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { VoteControlResult } from "./room-results";

export function createVoteCommands({
  rooms,
  dispatch,
}: {
  rooms: Map<string, Room>;
  dispatch: Dispatch;
}) {
  return {
    openVote(
      code: string,
      playerId: string,
      roundId: string,
      durationMs: number,
    ): VoteControlResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      const { phase, round } = room.game;
      if (round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (phase !== "voting" || round.vote?.status !== "pending") {
        return { ok: false, code: "INVALID_PHASE" };
      }
      dispatch(room, { type: "open_vote", durationMs });
      return { ok: true };
    },

    closeVote(code: string, playerId: string): VoteControlResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      const { phase, round } = room.game;
      if (phase !== "voting" || round?.vote?.status !== "open") {
        return { ok: false, code: "INVALID_PHASE" };
      }
      dispatch(room, { type: "next" });
      return { ok: true };
    },
  };
}
