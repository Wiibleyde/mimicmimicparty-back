import type { GameMode } from "./machine";

export function requiredSounds(mode: GameMode): number {
  return mode.uniqueSounds ? mode.rounds : 1;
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
