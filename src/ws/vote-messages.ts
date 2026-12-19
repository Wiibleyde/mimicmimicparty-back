import { voteCandidateIds, voteCounts, voteWinnerIds } from "../game/core/vote-selectors";
import type { Room } from "../game/runtime/room";
import { takeService } from "../modules/takes/service";
import type { PhaseVote } from "./protocol";

export function phaseVote(room: Room): PhaseVote | null {
  const vote = room.game.round?.vote;
  if (!vote) return null;
  return {
    status: vote.status,
    candidates: voteCandidateIds(room.game).map((playerId) => ({
      playerId,
      takeUrl: takeService.revealedTakeUrlOf(room, playerId),
    })),
    counts: voteCounts(room.game),
    winnerIds: voteWinnerIds(room.game),
  };
}
