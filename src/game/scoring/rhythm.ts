import type { SoundFeatures } from "./features";

export const DEFAULT_TOLERANCE_MS = 120;

const ANCHOR_EXPECTED_ONSETS = 3;
const ANCHOR_SUNG_ONSETS = 5;

export type RhythmOptions = { toleranceMs?: number };

export type RhythmScore = {
  score: number;
  shiftMs: number | null;
  meanOffsetMs: number | null;
  matched: number;
  missed: number;
  extra: number;
};

export function scoreRhythm(
  reference: SoundFeatures,
  imitation: SoundFeatures,
  { toleranceMs = DEFAULT_TOLERANCE_MS }: RhythmOptions = {},
): RhythmScore | null {
  if (!(toleranceMs > 0)) throw new RangeError(`toleranceMs must be positive: ${toleranceMs}`);
  const expected = reference.onsets;
  const sung = imitation.onsets;
  if (expected.length === 0) return null;
  if (sung.length === 0) {
    return {
      score: 0,
      shiftMs: null,
      meanOffsetMs: null,
      matched: 0,
      missed: expected.length,
      extra: 0,
    };
  }
  let shiftMs = 0;
  let offsets: number[] = [];
  let total = 0;
  for (const shift of anchorShifts(expected, sung)) {
    const candidate = align(
      expected,
      sung.map((onset) => onset - shift),
      toleranceMs,
    );
    const candidateTotal = sum(candidate.map((offset) => credit(offset, toleranceMs)));
    if (candidateTotal > total) {
      shiftMs = shift;
      offsets = candidate;
      total = candidateTotal;
    }
  }
  return {
    score: Math.round((100 * 2 * total) / (expected.length + sung.length)),
    shiftMs,
    meanOffsetMs: offsets.length === 0 ? null : Math.round(sum(offsets) / offsets.length),
    matched: offsets.length,
    missed: expected.length - offsets.length,
    extra: sung.length - offsets.length,
  };
}

const credit = (offset: number, toleranceMs: number) => 1 - Math.abs(offset) / (2 * toleranceMs);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function anchorShifts(expected: number[], sung: number[]): number[] {
  return expected
    .slice(0, ANCHOR_EXPECTED_ONSETS)
    .flatMap((anchor) => sung.slice(0, ANCHOR_SUNG_ONSETS).map((onset) => onset - anchor));
}

function align(expected: number[], sung: number[], toleranceMs: number): number[] {
  const offset = (i: number, j: number) => (sung[j] ?? 0) - (expected[i] ?? 0);
  const gain = (i: number, j: number) =>
    Math.abs(offset(i, j)) <= toleranceMs ? credit(offset(i, j), toleranceMs) : -Infinity;
  const best = Array.from({ length: expected.length + 1 }, () => new Float64Array(sung.length + 1));
  const at = (i: number, j: number) => best[i]?.[j] ?? 0;
  for (let i = 1; i <= expected.length; i++) {
    const row = best[i] ?? new Float64Array();
    for (let j = 1; j <= sung.length; j++) {
      row[j] = Math.max(at(i - 1, j), at(i, j - 1), at(i - 1, j - 1) + gain(i - 1, j - 1));
    }
  }

  const offsets: number[] = [];
  let i = expected.length;
  let j = sung.length;
  while (i > 0 && j > 0) {
    if (at(i, j) === at(i - 1, j)) {
      i--;
    } else if (at(i, j) === at(i, j - 1)) {
      j--;
    } else {
      offsets.push(offset(i - 1, j - 1));
      i--;
      j--;
    }
  }
  return offsets.reverse();
}
