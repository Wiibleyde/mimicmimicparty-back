import type { GameMode } from "../core/types";
import { classicMode } from "./classic";

export const telephoneMode: GameMode = {
  ...classicMode,
  id: "telephone",
  rounds: 2,
  minPlayers: 3,
};
