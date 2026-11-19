import type { SoundFeatures } from "./features";

export const DEFAULT_MAX_ERROR_SEMITONES = 3;

const CONTOUR_POINTS = 100;
const MIN_VOICED_RATIO = 0.3;
const MIN_REFERENCE_RANGE_SEMITONES = 1;

export type PitchOptions = { maxErrorSemitones?: number };

export type PitchScore = {
  score: number;
  shiftSemitones: number | null;
  meanErrorSemitones: number | null;
};

export function scorePitch(
  reference: SoundFeatures,
  imitation: SoundFeatures,
  { maxErrorSemitones = DEFAULT_MAX_ERROR_SEMITONES }: PitchOptions = {},
): PitchScore | null {
  if (!(maxErrorSemitones > 0)) {
    throw new RangeError(`maxErrorSemitones must be positive: ${maxErrorSemitones}`);
  }
  const referenceVoiced = voiced(reference.pitch);
  const imitationVoiced = voiced(imitation.pitch);
  if (range(referenceVoiced) < MIN_REFERENCE_RANGE_SEMITONES) return null;
  if (imitationVoiced.length === 0) {
    return { score: 0, shiftSemitones: null, meanErrorSemitones: null };
  }
  const expected = stretch(referenceVoiced, CONTOUR_POINTS);
  const sung = stretch(imitationVoiced, CONTOUR_POINTS);
  const differences = sung.map((value, i) => value - (expected[i] ?? 0));
  const shift = transposition(differences);
  const meanError = foldedError(differences, shift);
  const voicedRatio =
    (imitationVoiced.length * imitation.hopMs) / (referenceVoiced.length * reference.hopMs);
  const coverage = Math.min(1, voicedRatio / MIN_VOICED_RATIO);
  const accuracy = Math.max(0, 1 - meanError / maxErrorSemitones);
  return {
    score: Math.round(100 * accuracy * coverage),
    shiftSemitones: round2(shift),
    meanErrorSemitones: round2(meanError),
  };
}

const voiced = (pitch: (number | null)[]) => pitch.filter((value) => value !== null);

function stretch(values: number[], length: number): number[] {
  return Array.from({ length }, (_, i) => {
    const position = (i * (values.length - 1)) / (length - 1);
    const index = Math.floor(position);
    const current = values[index] ?? 0;
    const next = values[index + 1] ?? current;
    return current + (next - current) * (position - index);
  });
}

const foldOctave = (semitones: number) => semitones - 12 * Math.round(semitones / 12);

const foldedError = (differences: number[], shift: number) =>
  mean(differences.map((difference) => Math.abs(foldOctave(difference - shift))));

function transposition(differences: number[]): number {
  let best = 0;
  let bestError = Infinity;
  for (const candidate of differences) {
    const error = foldedError(differences, candidate);
    if (error < bestError) {
      best = candidate;
      bestError = error;
    }
  }
  return best;
}

function range(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const at = (quantile: number) => sorted[Math.floor(quantile * (sorted.length - 1))] ?? 0;
  return at(0.9) - at(0.1);
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const round2 = (value: number) => Math.round(value * 100) / 100;
