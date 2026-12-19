import type { GameMode } from "../core/types";
import { classicMode } from "./classic";

export const publicVoteMode: GameMode = {
  ...classicMode,
  id: "public_vote",
  minPlayers: 2,
};
