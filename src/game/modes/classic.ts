import type { GameMode } from "../core/machine";

export const classicMode: GameMode = {
  id: "classic",
  rounds: 3,
  durations: { listeningMs: 10_000, imitatingMs: 15_000, resultsMs: 8_000 },
};
