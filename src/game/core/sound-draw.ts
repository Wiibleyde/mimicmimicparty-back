import { shuffle } from "./shuffle";
import type { GameMode } from "./types";

/** En Son mystère, les leurres s'ajoutent aux sons des manches, sans jamais en reprendre un. */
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
  const decoys = pool.filter((id) => !soundIds.includes(id));
  return soundIds.map((soundId) =>
    shuffle([soundId, ...shuffle(decoys, random).slice(0, choiceCount - 1)], random),
  );
}
