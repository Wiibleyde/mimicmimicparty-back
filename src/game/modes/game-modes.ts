import type { GameMode, GameModeId } from "../core/types";
import { classicMode } from "./classic";
import { mysteryMode } from "./mystery";
import { publicVoteMode } from "./public-vote";
import { telephoneMode } from "./telephone";

export type GameModes = Partial<Record<GameModeId, GameMode>> & { classic: GameMode };

export const GAME_MODE_IDS: readonly GameModeId[] = [
  "classic",
  "telephone",
  "public_vote",
  "mystery",
];

/** Modes qu'une salle peut choisir : les autres identifiants sont annoncés mais pas encore jouables (`MODE_UNAVAILABLE`). */
export const gameModes: GameModes = {
  classic: classicMode,
  telephone: telephoneMode,
  mystery: mysteryMode,
  public_vote: publicVoteMode,
};
