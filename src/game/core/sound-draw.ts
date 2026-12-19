import { shuffle } from "./shuffle";
import type { GameMode } from "./types";

/** En Son mystère, la marge de leurres évite que la dernière réponse se trouve par élimination. */
export function requiredSounds(mode: GameMode): number {
  const decoys = mode.mystery ? mode.mystery.choiceCount - 1 : 0;
  return (mode.uniqueSounds ? mode.rounds : 1) + decoys;
}

export function drawSounds(
  pool: readonly string[],
  mode: GameMode,
  random: () => number,
): string[] | null {
  if (pool.length < requiredSounds(mode)) return null;
  const remaining = [...pool];
  return Array.from({ length: mode.rounds }, () => {
    const index = Math.floor(random() * remaining.length);
    if (!mode.uniqueSounds) return remaining[index] as string;
    return remaining.splice(index, 1)[0] as string;
  });
}

export function drawChoices(
  pool: readonly string[],
  soundIds: readonly string[],
  choiceCount: number,
  random: () => number,
): string[][] {
  return soundIds.map((soundId, round) => {
    // Un son déjà joué ne peut plus être la réponse : comme leurre, il se repérerait.
    const played = soundIds.slice(0, round + 1);
    const decoys = pool.filter((id) => !played.includes(id));
    return shuffle([soundId, ...shuffle(decoys, random).slice(0, choiceCount - 1)], random);
  });
}
