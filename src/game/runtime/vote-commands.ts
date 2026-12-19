import { canVote } from "../core/vote-selectors";
import type { Room } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { VoteControlResult, VoteResult } from "./room-results";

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

    vote(code: string, spectatorId: string, roundId: string, targetId: string): VoteResult {
      const room = rooms.get(code);
      if (!room || room.game.round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      const { phase, round } = room.game;
      if (phase !== "voting" || round.vote?.status !== "open") {
        return { ok: false, code: "INVALID_PHASE" };
      }
      if (!canVote(room.game, targetId)) return { ok: false, code: "INVALID_VOTE" };
      dispatch(room, { type: "vote", voterId: spectatorId, targetId });
      return { ok: true };
    },
  };
}
