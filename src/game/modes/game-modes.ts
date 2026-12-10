import type { GameMode } from "../core/types";
import { classicMode } from "./classic";

export const gameModeIds = ["classic", "telephone", "public_vote", "mystery"] as const;

export type GameModeId = (typeof gameModeIds)[number];

export type GameModeRegistry = Partial<Record<GameModeId, GameMode>>;

/** Modes qu'une salle peut choisir : les autres identifiants sont annoncés mais pas encore jouables. */
export const playableModes: GameModeRegistry = { classic: classicMode };
