import type { GameMode, GameModeId } from "../core/types";
import { classicMode } from "./classic";
import { telephoneMode } from "./telephone";

export type GameModes = Record<GameModeId, GameMode>;

export const GAME_MODE_IDS: readonly GameModeId[] = ["classic", "telephone"];

export const gameModes: GameModes = { classic: classicMode, telephone: telephoneMode };
