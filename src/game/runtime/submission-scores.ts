import { logger } from "../../lib/logger";
import { chainSourceId } from "../core/chain-selectors";
import type { ChainSubmission, GameRound } from "../core/types";
import type { SoundFeatures } from "../scoring/features";
import { scoreRhythm } from "../scoring/rhythm";
import { NOT_SUBMITTED, scoreTake, type TakeScore } from "../scoring/take";
import type { Room } from "./room";

const scoreAgainst = (heard: SoundFeatures | undefined, features: SoundFeatures) =>
  heard ? scoreTake(heard, features) : NOT_SUBMITTED;

/** Retard moyen des attaques : décalage global retenu par le score de rythme, plus l'écart restant. */
function takeOffsetMs(heard: SoundFeatures | undefined, features: SoundFeatures): number | null {
  const rhythm = heard ? scoreRhythm(heard, features) : null;
  if (!rhythm || rhythm.shiftMs === null || rhythm.meanOffsetMs === null) return null;
  return rhythm.shiftMs + rhythm.meanOffsetMs;
}

/** En chaîne, `score` compare la prise à ce que le joueur a écouté (maillon précédent ou original). */
export function submissionScores(
  room: Room,
  round: GameRound,
  playerId: string,
  features: SoundFeatures,
): { score: TakeScore; offsetMs?: number | null; chain?: ChainSubmission; hasAudio?: boolean } {
  const reference = round.soundId ? room.references.get(round.soundId) : undefined;
  if (!reference) logger.warn({ roomCode: room.code, soundId: round.soundId }, "Reference missing");
  const originalScore = scoreAgainst(reference, features);
  const { takeAudio } = room;
  const hasAudio = takeAudio?.roundId === round.id && takeAudio.playerIds.has(playerId);
  if (round.mystery) return { score: originalScore, hasAudio };
  if (!round.chain) return { score: originalScore, offsetMs: takeOffsetMs(reference, features) };
  const sourceId = chainSourceId(round);
  const heard = sourceId === null ? reference : round.chain.features.get(sourceId);
  return {
    score: scoreAgainst(heard, features),
    offsetMs: takeOffsetMs(heard, features),
    chain: { originalScore, features, hasAudio },
  };
}
