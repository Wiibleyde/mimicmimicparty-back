import { voteCandidateIds, voteCounts, voteWinnerIds } from "../game/core/vote-selectors";
import type { Room } from "../game/runtime/room";
import { takeService } from "../modules/takes/service";
import type { PhaseVote, ServerMessage } from "./protocol";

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

/** Le décompte final part avec `phase_changed` : rien à envoyer une fois le vote clôturé. */
export function voteUpdate({ game }: Room): ServerMessage | undefined {
  if (game.phase !== "voting" || !game.round) return undefined;
  return { type: "vote_update", payload: { roundId: game.round.id, counts: voteCounts(game) } };
}

export function voteRecorded({ game }: Room, spectatorId: string): ServerMessage | undefined {
  const targetPlayerId = game.round?.vote?.ballots.get(spectatorId);
  if (!game.round || !targetPlayerId) return undefined;
  return { type: "vote_recorded", payload: { roundId: game.round.id, targetPlayerId } };
}
