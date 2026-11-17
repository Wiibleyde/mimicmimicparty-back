import type { GameMode } from "./machine";

export function drawSounds(
  pool: readonly string[],
  mode: GameMode,
  random: () => number,
): string[] | null {
  if (pool.length === 0) return null;
  return Array.from(
    { length: mode.rounds },
    () => pool[Math.floor(random() * pool.length)] as string,
  );
}
