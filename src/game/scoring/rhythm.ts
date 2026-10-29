import type { SoundFeatures } from "./features";

export const DEFAULT_TOLERANCE_MS = 120;

export type RhythmOptions = { toleranceMs?: number };

export type RhythmScore = {
  score: number;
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
  const expected = reference.onsets;
  const [firstExpected] = expected;
  const [firstSung] = imitation.onsets;
  if (firstExpected === undefined) return null;
  if (firstSung === undefined) {
    return { score: 0, meanOffsetMs: null, matched: 0, missed: expected.length, extra: 0 };
  }
  const sung = imitation.onsets.map((onset) => onset - firstSung + firstExpected);
  const offsets = matchOnsets(expected, sung)
    .map(([i, j]) => (sung[j] ?? 0) - (expected[i] ?? 0))
    .filter((offset) => Math.abs(offset) <= toleranceMs);
  const credit = offsets.reduce((sum, offset) => sum + 1 - Math.abs(offset) / (2 * toleranceMs), 0);
  return {
    score: Math.round((100 * 2 * credit) / (expected.length + sung.length)),
    meanOffsetMs:
      offsets.length === 0
        ? null
        : Math.round(offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length),
    matched: offsets.length,
    missed: expected.length - offsets.length,
    extra: sung.length - offsets.length,
  };
}

function matchOnsets(expected: number[], sung: number[]): [number, number][] {
  const distance = (i: number, j: number) => Math.abs((sung[j] ?? 0) - (expected[i] ?? 0));
  const cost: Float64Array[] = [];
  const at = (i: number, j: number) => cost[i]?.[j] ?? Infinity;
  for (let i = 0; i < expected.length; i++) {
    const row = new Float64Array(sung.length);
    cost.push(row);
    for (let j = 0; j < sung.length; j++) {
      const previous =
        i === 0 && j === 0 ? 0 : Math.min(at(i - 1, j - 1), at(i - 1, j), at(i, j - 1));
      row[j] = distance(i, j) + previous;
    }
  }

  const path: [number, number][] = [];
  let i = expected.length - 1;
  let j = sung.length - 1;
  while (i >= 0 && j >= 0) {
    path.push([i, j]);
    const diagonal = at(i - 1, j - 1);
    if (i > 0 && j > 0 && diagonal <= at(i - 1, j) && diagonal <= at(i, j - 1)) {
      i--;
      j--;
    } else if (i > 0 && (j === 0 || at(i - 1, j) <= at(i, j - 1))) {
      i--;
    } else {
      j--;
    }
  }

  const usedExpected = new Set<number>();
  const usedSung = new Set<number>();
  return path
    .toSorted(([i1, j1], [i2, j2]) => distance(i1, j1) - distance(i2, j2))
    .filter(([i, j]) => {
      if (usedExpected.has(i) || usedSung.has(j)) return false;
      usedExpected.add(i);
      usedSung.add(j);
      return true;
    });
}
