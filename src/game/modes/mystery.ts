import type { GameMode } from "../core/types";
import { classicMode } from "./classic";

/** `rounds` n'est pas utilisé : la partie a une manche par joueur présent au lancement. */
export const mysteryMode: GameMode = {
  ...classicMode,
  id: "mystery",
  minPlayers: 3,
  mystery: {
    guessingMs: 25_000,
    choiceCount: 4,
    guesserMaxPoints: 100,
    guesserMinPoints: 50,
    imitatorMaxPoints: 100,
  },
};
