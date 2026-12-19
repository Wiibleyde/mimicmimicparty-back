import type { GameMode } from "../core/types";

export const classicMode: GameMode = {
  id: "classic",
  rounds: 3,
  minPlayers: 1,
  uniqueSounds: true,
  durations: {
    wheelMs: 6_000,
    listeningMs: 10_000,
    countdownMs: 3_000,
    imitatingMs: 15_000,
    submitGraceMs: 2_000,
    revealPaddingMs: 3_000,
    takeListeningPaddingMs: 1_000,
    resultsMs: 8_000,
    funnyVoteMs: 15_000,
  },
};
