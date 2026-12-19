import type { AdvanceMode } from "../core/types";
import type { Admission, PackRefusal, Room, Spectator } from "./room";

export type JoinableRoomResult =
  | { ok: true; room: Room }
  | { ok: false; code: "ROOM_NOT_FOUND" | "GAME_STARTED" | "ROOM_FULL" };

export type JoinResult =
  | ({ ok: true } & Admission)
  | { ok: false; code: "ROOM_NOT_FOUND" | "GAME_STARTED" | "ROOM_FULL" }
  | { ok: false; code: "NICKNAME_TAKEN" | "COLOR_TAKEN" | "ALREADY_IN_ROOM" };

export type WatchResult =
  | { ok: true; spectator: Spectator; sessionToken: string }
  | { ok: false; code: "ROOM_NOT_FOUND" | "NOT_WATCHABLE" | "SPECTATORS_FULL" };

export type OverlayTokenResult = { ok: true; token: string } | { ok: false; code: "NOT_HOST" };

export type StartRefusal =
  | {
      ok: false;
      code: "NOT_HOST" | "GAME_ALREADY_STARTED" | "PLAYERS_NOT_READY" | PackRefusal;
    }
  | { ok: false; code: "NOT_ENOUGH_PLAYERS"; minPlayers: number }
  | { ok: false; code: "NOT_ENOUGH_SOUNDS"; available: number; required: number };

export type StartOptions = { rounds?: number; advance?: AdvanceMode };

export type StartResult = { ok: true; room: Room } | StartRefusal;

export type LobbyReadyResult = { ok: true } | { ok: false; code: "GAME_ALREADY_STARTED" };

export type SettingsResult =
  | { ok: true }
  | { ok: false; code: "NOT_HOST" | "GAME_ALREADY_STARTED" | "MODE_UNAVAILABLE" };

export type PlayAgainResult = { ok: true } | { ok: false; code: "NOT_HOST" | "INVALID_PHASE" };

export type NextResult = { ok: true } | { ok: false; code: "NOT_HOST" | "INVALID_PHASE" };

export type VoteControlResult =
  | { ok: true }
  | { ok: false; code: "NOT_HOST" | "ROUND_NOT_FOUND" | "INVALID_PHASE" };

export type VoteResult =
  | { ok: true }
  | { ok: false; code: "ROUND_NOT_FOUND" | "INVALID_PHASE" | "INVALID_VOTE" };

export type RevealPlayerResult =
  | { ok: true }
  | { ok: false; code: "NOT_HOST" | "INVALID_PHASE" | "INVALID_REVEAL_TARGET" };

export type FavoriteResult =
  | { ok: true }
  | {
      ok: false;
      reason: "UNKNOWN_ROUND" | "VOTE_CLOSED" | "INVALID_TARGET" | "INVALID_FUNNY_TARGET";
    };

export type ReadyResult = { ok: true } | { ok: false; code: "ROUND_NOT_FOUND" };

export type SubmitResult =
  | { ok: true }
  | { ok: false; code: "ROUND_NOT_FOUND" | "INVALID_PHASE" | "PLAYER_SKIPPED" | "NOT_YOUR_TURN" };

export type GuessResult =
  | { ok: true }
  | { ok: false; code: "ROUND_NOT_FOUND" | "INVALID_PHASE" | "INVALID_GUESS" };

export type PlaybackReport = {
  roundId: string;
  startAt: number;
  players: { playerId: string; deltaMs: number }[];
  spreadMs: number;
};

export type PlaybackResult =
  | { ok: true; room: Room; report: PlaybackReport }
  | { ok: false; code: "ROUND_NOT_FOUND" | "PLAYER_SKIPPED" };
