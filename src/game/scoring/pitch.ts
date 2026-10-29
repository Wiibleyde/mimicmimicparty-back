import type { SoundFeatures } from "./features";

export const DEFAULT_MAX_ERROR_SEMITONES = 3;

const CONTOUR_POINTS = 100;
const MIN_VOICED_RATIO = 0.3;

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
  const referenceVoiced = voiced(reference.pitch);
  const imitationVoiced = voiced(imitation.pitch);
  if (referenceVoiced.length === 0) return null;
  if (imitationVoiced.length === 0) {
    return { score: 0, shiftSemitones: null, meanErrorSemitones: null };
  }
  const expected = stretch(referenceVoiced, CONTOUR_POINTS);
  const sung = stretch(imitationVoiced, CONTOUR_POINTS);
  const differences = sung.map((value, i) => value - (expected[i] ?? 0));
  const shift = median(differences);
  const meanError = mean(differences.map((difference) => Math.abs(foldOctave(difference - shift))));
  const coverage = Math.min(1, imitationVoiced.length / referenceVoiced.length / MIN_VOICED_RATIO);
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

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const round2 = (value: number) => Math.round(value * 100) / 100;
