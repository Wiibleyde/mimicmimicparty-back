import { logger } from "../../lib/logger";
import { chainSourceId } from "../core/chain-selectors";
import type { ChainSubmission, GameRound } from "../core/types";
import type { SoundFeatures } from "../scoring/features";
import { NOT_SUBMITTED, scoreTake, type TakeScore } from "../scoring/take";
import type { Room } from "./room";

const scoreAgainst = (heard: SoundFeatures | undefined, features: SoundFeatures) =>
  heard ? scoreTake(heard, features) : NOT_SUBMITTED;

/** En chaîne, `score` compare la prise à ce que le joueur a écouté (maillon précédent ou original). */
export function submissionScores(
  room: Room,
  round: GameRound,
  playerId: string,
  features: SoundFeatures,
): { score: TakeScore; chain?: ChainSubmission; hasAudio?: boolean } {
  const reference = round.soundId ? room.references.get(round.soundId) : undefined;
  if (!reference) logger.warn({ roomCode: room.code, soundId: round.soundId }, "Reference missing");
  const originalScore = scoreAgainst(reference, features);
  const { takeAudio } = room;
  const hasAudio = takeAudio?.roundId === round.id && takeAudio.playerIds.has(playerId);
  if (round.mystery) return { score: originalScore, hasAudio };
  if (!round.chain) return { score: originalScore };
  const sourceId = chainSourceId(round);
  const heard = sourceId === null ? reference : round.chain.features.get(sourceId);
  return { score: scoreAgainst(heard, features), chain: { originalScore, features, hasAudio } };
}
