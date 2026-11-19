import type { SoundFeatures } from "./features";
import { type PitchOptions, scorePitch } from "./pitch";
import { type RhythmOptions, scoreRhythm } from "./rhythm";

export const PITCH_WEIGHT = 0.7;
export const RHYTHM_WEIGHT = 0.3;

export type TakeScore = { total: number; pitch: number | null; rhythm: number | null };

export type RoundResults = { roundId: string; scores: Record<string, TakeScore> };

export type TakeOptions = { pitch?: PitchOptions; rhythm?: RhythmOptions };

export const NOT_SUBMITTED: TakeScore = { total: 0, pitch: null, rhythm: null };

export function scoreTake(
  reference: SoundFeatures,
  imitation: SoundFeatures | null,
  options: TakeOptions = {},
): TakeScore {
  if (!imitation) return NOT_SUBMITTED;
  const pitch = scorePitch(reference, imitation, options.pitch)?.score ?? null;
  const rhythm = scoreRhythm(reference, imitation, options.rhythm)?.score ?? null;
  return { total: Math.round(weighted(pitch, rhythm)), pitch, rhythm };
}

function weighted(pitch: number | null, rhythm: number | null): number {
  if (pitch === null) return rhythm ?? 0;
  if (rhythm === null) return pitch;
  return PITCH_WEIGHT * pitch + RHYTHM_WEIGHT * rhythm;
}

export function roundResults(
  roundId: string,
  playerIds: readonly string[],
  takes: Readonly<Record<string, TakeScore>>,
): RoundResults {
  return {
    roundId,
    scores: Object.fromEntries(playerIds.map((id) => [id, takes[id] ?? NOT_SUBMITTED])),
  };
}
