import { chainSourceId, isTurnPhase } from "../../game/core/chain-selectors";
import type { Room } from "../../game/runtime/room";

export const takeUrl = (code: string, roundId: string, playerId: string) =>
  `/rooms/${code}/rounds/${roundId}/takes/${playerId}.mp3`;

export const isRevealed = (room: Room, roundId: string, playerId: string) => {
  const { phase, round } = room.game;
  if ((phase !== "reveal" && phase !== "voting") || round?.id !== roundId) return false;
  const position = round.revealOrder.indexOf(playerId);
  return position !== -1 && position <= round.maxRevealIndex;
};

/** En Son mystère, la prise de l'imitateur est servie aux devineurs pendant la devinette. */
export const isMysteryTake = (room: Room, roundId: string, playerId: string) => {
  const { phase, round } = room.game;
  return round?.id === roundId && phase === "guessing" && round.mystery?.imitatorId === playerId;
};

/** En chaîne, la prise du maillon source est servie au joueur actif pour qu'il l'écoute. */
export const isChainSource = (room: Room, roundId: string, playerId: string) => {
  const { phase, round } = room.game;
  return round?.id === roundId && isTurnPhase(phase) && chainSourceId(round) === playerId;
};
