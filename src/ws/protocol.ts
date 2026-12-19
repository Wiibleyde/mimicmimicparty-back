import type { ChainLinkStatus } from "../game/core/chain-selectors";
import type { FavoriteResults } from "../game/core/favorites";
import type { LeaderboardEntry } from "../game/core/leaderboard";
import type { GameTitle } from "../game/core/titles";
import type { AdvanceMode, GameModeId, Phase, VoteState } from "../game/core/types";
import { VOICE_CHAT_MODES, type VoiceChatMode } from "../game/core/voice-policy";
import type { WheelRuleId } from "../game/core/wheel-rules";
import { GAME_MODE_IDS } from "../game/modes/game-modes";
import type { Player, RoomSettings } from "../game/runtime/room";
import type { PlaybackReport } from "../game/runtime/room-results";
import type { SoundFeatures } from "../game/scoring/features";
import type { RoundResults, TakeScore } from "../game/scoring/take";
import { describeFeaturesError, featuresSchema } from "../lib/features-schema";
import { limits } from "../lib/limits";
import type { ReplayControl, ReplayState, ReplayTake } from "../modules/takes/replays";

type ChainLink = {
  playerId: string;
  /** Maillon écouté, `null` pour le son original. */
  sourcePlayerId: string | null;
  status: ChainLinkStatus;
  takeUrl: string | null;
  originalScore: number | null;
  previousScore: number | null;
};

export type PhaseChain = {
  activePlayerId: string | null;
  sourceUrl: string | null;
  links: ChainLink[];
};

/** Son mystère, vu par le destinataire du message : le nom du son ne va jamais à l'imitateur avant les résultats. */
export type PhaseMystery = {
  imitatorId: string;
  /** Noms des sons proposés, `null` pour l'imitateur avant les résultats. */
  choices: string[] | null;
  /** Devineurs qui ont répondu, sans leur choix. */
  guessedIds: string[];
  /** Choix du destinataire (index dans `choices`), `null` s'il n'a pas répondu. */
  ownChoice: number | null;
  /** Prise de l'imitateur, seulement pendant la devinette. */
  takeUrl: string | null;
  /** Bonne réponse (index dans `choices`), choix de chaque devineur et points du round (règle de la roue comprise) : seulement aux résultats. */
  answer: number | null;
  guesses: Record<string, number> | null;
  points: Record<string, number> | null;
};

export type PhaseVote = {
  status: VoteState["status"];
  /** Prise écoutable pendant la phase `voting`, `null` sans audio. */
  candidates: { playerId: string; takeUrl: string | null }[];
  counts: Record<string, number>;
  /** Vide avant la clôture et sans aucun vote, plusieurs en cas d'égalité. */
  winnerIds: string[];
};

export type PhaseRound = {
  id: string;
  index: number;
  total: number;
  mode: GameModeId;
  rule: WheelRuleId;
  soundId: string | null;
  soundUrl: string | null;
  startAt: number | null;
  skippedIds: string[];
  revealOrder: string[];
  revealedPlayerId: string | null;
  takeUrl: string | null;
  revealedScore: TakeScore | null;
  /** `revealedScore.total` avec la règle de la roue (x2, +50) : le total qui compte au classement. */
  revealedTotal: number | null;
  scores: Record<string, number>;
  chain: PhaseChain | null;
  mystery: PhaseMystery | null;
  vote: PhaseVote | null;
};

/**
 * Envoyé seulement si le chat vocal est configuré. `open` : les joueurs peuvent parler dans cette phase.
 * `cameraPlayerId` : seul joueur dont la caméra peut être montrée en ce moment.
 */
type VoiceState = { open: boolean; cameraPlayerId: string | null };

export type ClientMessage =
  | { type: "ping"; payload: { ts: number } }
  | { type: "rejoin"; payload: { code: string; sessionToken: string } }
  | { type: "start_game"; payload?: { rounds?: number; advance?: AdvanceMode } }
  | { type: "update_settings"; payload: Partial<RoomSettings> }
  | { type: "next" }
  | { type: "reveal_player"; payload: { playerId: string } }
  | { type: "open_vote"; payload: { roundId: string; duration: number } }
  | { type: "close_vote" }
  | { type: "favorite"; payload: { roundId: string; playerId: string } }
  | { type: "lobby_ready"; payload: { ready: boolean } }
  | { type: "set_camera"; payload: { on: boolean } }
  | { type: "play_again" }
  | { type: "keep_takes"; payload: { keep: boolean } }
  | { type: "replay_control"; payload: ReplayControl }
  | { type: "ready"; payload: { roundId: string } }
  | { type: "playback_started"; payload: { roundId: string; playedAt: number } }
  | { type: "imitation_submitted"; payload: { roundId: string; features: SoundFeatures } }
  | { type: "guess"; payload: { roundId: string; choice: number } };

type Ballot = { roundId: string; targetPlayerId: string };

/** Messages acceptés sur `/ws/watch` : le public ne peut envoyer aucune commande de joueur. */
export type AudienceClientMessage =
  | { type: "ping"; payload: { ts: number } }
  | { type: "rejoin"; payload: { code: string; sessionToken: string } }
  | { type: "overlay"; payload: { code: string; token: string } }
  | { type: "vote"; payload: Ballot };

export type ServerMessage =
  | { type: "welcome"; payload: { clientId: string } }
  | {
      type: "players_updated";
      payload: { hostId: string; players: Player[] };
    }
  | { type: "settings_updated"; payload: RoomSettings }
  | { type: "voice_state"; payload: VoiceState }
  | { type: "spectators_updated"; payload: { count: number } }
  | { type: "player_disconnected"; payload: { playerId: string } }
  | { type: "player_reconnected"; payload: { playerId: string } }
  | { type: "game_started" }
  | {
      type: "phase_changed";
      payload: { phase: Phase; round: PhaseRound | null; deadline: number | null };
    }
  | { type: "vote_update"; payload: { roundId: string; counts: Record<string, number> } }
  | { type: "vote_recorded"; payload: Ballot }
  | { type: "ready_progress"; payload: { roundId: string; ready: number; total: number } }
  | { type: "round_started"; payload: { roundId: string; startAt: number } }
  | { type: "round_results"; payload: RoundResults }
  | { type: "leaderboard"; payload: { entries: LeaderboardEntry[] } }
  | { type: "favorites"; payload: FavoriteResults }
  | { type: "titles"; payload: { titles: GameTitle[] } }
  | { type: "replay_takes"; payload: { takes: ReplayTake[] } }
  | { type: "replay_state"; payload: ReplayState }
  | { type: "playback_report"; payload: PlaybackReport }
  | { type: "pong"; payload: { ts: number; serverTs: number } }
  | { type: "error"; payload: { code: ErrorCode; message: string } };

export type AccountServerMessage =
  | { type: "presence_snapshot"; payload: { onlineIds: string[] } }
  | { type: "friend_presence"; payload: { userId: string; online: boolean } }
  | { type: "friends_changed" }
  | {
      type: "invitation_received";
      payload: {
        invitationId: string;
        roomCode: string;
        from: { userId: string; pseudo: string; avatarUrl: string | null };
        expiresAt: number;
      };
    }
  | { type: "invitation_expired"; payload: { invitationId: string } }
  | {
      type: "sanction_received";
      payload: {
        sanctionType: "WARNING" | "MUTE" | "BAN";
        reason: string;
        expiresAt: number | null;
      };
    }
  | {
      type: "submission_reviewed";
      payload: {
        submissionId: string;
        name: string;
        status: "ACCEPTED" | "REJECTED" | "NEEDS_CHANGES";
        comment: string | null;
      };
    };

export type ErrorCode =
  | "INVALID_JSON"
  | "INVALID_MESSAGE"
  | "NOT_HOST"
  | "GAME_ALREADY_STARTED"
  | "PLAYERS_NOT_READY"
  | "NOT_ENOUGH_SOUNDS"
  | "NOT_ENOUGH_PLAYERS"
  | "NOT_YOUR_TURN"
  | "PACK_UNAVAILABLE"
  | "PACK_LOCKED"
  | "MODE_UNAVAILABLE"
  | "ROUND_NOT_FOUND"
  | "INVALID_PHASE"
  | "INVALID_REVEAL_TARGET"
  | "INVALID_FAVORITE"
  | "INVALID_VOTE"
  | "INVALID_REPLAY"
  | "PLAYER_SKIPPED"
  | "INVALID_GUESS"
  | "INVALID_SESSION"
  | "INTERNAL_ERROR";

export type ParseResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; code: ErrorCode; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isRoundCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= limits.maxRounds;

const isAdvanceMode = (value: unknown): value is AdvanceMode =>
  value === "auto" || value === "manual";

const isVoteDuration = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= limits.voteMinDurationMs &&
  (value as number) <= limits.voteMaxDurationMs;

const isPackIdList = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= limits.gamePacksMax &&
  value.every((id) => typeof id === "string") &&
  new Set(value).size === value.length;

const isGameModeId = (value: unknown): value is GameModeId =>
  GAME_MODE_IDS.includes(value as GameModeId);

const isVoiceChatMode = (value: unknown): value is VoiceChatMode =>
  VOICE_CHAT_MODES.includes(value as VoiceChatMode);

const isReplayControl = (value: unknown): value is ReplayControl =>
  isRecord(value) &&
  typeof value.roundId === "string" &&
  typeof value.playerId === "string" &&
  typeof value.positionMs === "number" &&
  value.positionMs >= 0 &&
  value.positionMs <= limits.replayPositionMaxMs &&
  typeof value.playing === "boolean";

function parseSettings(payload: unknown): Partial<RoomSettings> | undefined {
  if (!isRecord(payload)) return undefined;
  const { packIds, mode, voiceChatMode } = payload;
  if (packIds === undefined && mode === undefined && voiceChatMode === undefined) return undefined;
  if (packIds !== undefined && !isPackIdList(packIds)) return undefined;
  if (mode !== undefined && !isGameModeId(mode)) return undefined;
  if (voiceChatMode !== undefined && !isVoiceChatMode(voiceChatMode)) return undefined;
  return {
    ...(packIds !== undefined && { packIds }),
    ...(mode !== undefined && { mode }),
    ...(voiceChatMode !== undefined && { voiceChatMode }),
  };
}

export function parseClientMessage(raw: string | Buffer): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(typeof raw === "string" ? raw : raw.toString());
  } catch {
    return { ok: false, code: "INVALID_JSON", message: "Message is not valid JSON" };
  }

  if (!isRecord(data) || typeof data.type !== "string") {
    return { ok: false, code: "INVALID_MESSAGE", message: "Message must have a string `type`" };
  }

  const payload = data.payload;

  switch (data.type) {
    case "ping":
      if (isRecord(payload) && typeof payload.ts === "number") {
        return { ok: true, message: { type: "ping", payload: { ts: payload.ts } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`ping` requires a numeric `payload.ts`",
      };
    case "rejoin":
      if (
        isRecord(payload) &&
        typeof payload.code === "string" &&
        typeof payload.sessionToken === "string"
      ) {
        const { code, sessionToken } = payload;
        return { ok: true, message: { type: "rejoin", payload: { code, sessionToken } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`rejoin` requires string `payload.code` and `payload.sessionToken`",
      };
    case "start_game": {
      const rounds = isRecord(payload) ? payload.rounds : undefined;
      const advance = isRecord(payload) ? payload.advance : undefined;
      if (
        (payload !== undefined && !isRecord(payload)) ||
        (rounds !== undefined && !isRoundCount(rounds))
      ) {
        return {
          ok: false,
          code: "INVALID_MESSAGE",
          message: `\`start_game\` requires an integer \`payload.rounds\` between 1 and ${limits.maxRounds}`,
        };
      }
      if (advance !== undefined && !isAdvanceMode(advance)) {
        return {
          ok: false,
          code: "INVALID_MESSAGE",
          message: '`start_game` `payload.advance` must be "auto" or "manual"',
        };
      }
      if (rounds === undefined && advance === undefined) {
        return { ok: true, message: { type: "start_game" } };
      }
      const options = {
        ...(rounds !== undefined && { rounds }),
        ...(advance !== undefined && { advance }),
      };
      return { ok: true, message: { type: "start_game", payload: options } };
    }
    case "update_settings": {
      const settings = parseSettings(payload);
      if (settings) return { ok: true, message: { type: "update_settings", payload: settings } };
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: `\`update_settings\` requires \`payload.packIds\` (0 to ${limits.gamePacksMax} distinct strings), \`payload.mode\` (${GAME_MODE_IDS.join(", ")}) and/or \`payload.voiceChatMode\` (${VOICE_CHAT_MODES.join(", ")})`,
      };
    }
    case "play_again":
      return { ok: true, message: { type: "play_again" } };
    case "open_vote":
      if (
        isRecord(payload) &&
        typeof payload.roundId === "string" &&
        isVoteDuration(payload.duration)
      ) {
        const { roundId, duration } = payload;
        return { ok: true, message: { type: "open_vote", payload: { roundId, duration } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: `\`open_vote\` requires a string \`payload.roundId\` and an integer \`payload.duration\` between ${limits.voteMinDurationMs} and ${limits.voteMaxDurationMs} ms`,
      };
    case "close_vote":
      return { ok: true, message: { type: "close_vote" } };
    case "keep_takes":
      if (isRecord(payload) && typeof payload.keep === "boolean") {
        return { ok: true, message: { type: "keep_takes", payload: { keep: payload.keep } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`keep_takes` requires a boolean `payload.keep`",
      };
    case "replay_control":
      if (isReplayControl(payload)) {
        const { roundId, playerId, positionMs, playing } = payload;
        return {
          ok: true,
          message: { type: "replay_control", payload: { roundId, playerId, positionMs, playing } },
        };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: `\`replay_control\` requires string \`payload.roundId\` and \`payload.playerId\`, \`payload.positionMs\` between 0 and ${limits.replayPositionMaxMs} and a boolean \`payload.playing\``,
      };
    case "next":
      return { ok: true, message: { type: "next" } };
    case "reveal_player":
      if (isRecord(payload) && typeof payload.playerId === "string") {
        const { playerId } = payload;
        return { ok: true, message: { type: "reveal_player", payload: { playerId } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`reveal_player` requires a string `payload.playerId`",
      };
    case "favorite":
      if (
        isRecord(payload) &&
        typeof payload.roundId === "string" &&
        typeof payload.playerId === "string"
      ) {
        const { roundId, playerId } = payload;
        return { ok: true, message: { type: "favorite", payload: { roundId, playerId } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`favorite` requires string `payload.roundId` and `payload.playerId`",
      };
    case "lobby_ready":
      if (isRecord(payload) && typeof payload.ready === "boolean") {
        return { ok: true, message: { type: "lobby_ready", payload: { ready: payload.ready } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`lobby_ready` requires a boolean `payload.ready`",
      };
    case "set_camera":
      if (isRecord(payload) && typeof payload.on === "boolean") {
        return { ok: true, message: { type: "set_camera", payload: { on: payload.on } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`set_camera` requires a boolean `payload.on`",
      };
    case "ready":
      if (isRecord(payload) && typeof payload.roundId === "string") {
        return { ok: true, message: { type: "ready", payload: { roundId: payload.roundId } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`ready` requires a string `payload.roundId`",
      };
    case "playback_started":
      if (
        isRecord(payload) &&
        typeof payload.roundId === "string" &&
        typeof payload.playedAt === "number"
      ) {
        const { roundId, playedAt } = payload;
        return { ok: true, message: { type: "playback_started", payload: { roundId, playedAt } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message:
          "`playback_started` requires a string `payload.roundId` and a numeric `payload.playedAt`",
      };
    case "imitation_submitted": {
      if (!isRecord(payload) || typeof payload.roundId !== "string") {
        return {
          ok: false,
          code: "INVALID_MESSAGE",
          message: "`imitation_submitted` requires a string `payload.roundId`",
        };
      }
      const features = featuresSchema.safeParse(payload.features);
      if (!features.success) {
        return {
          ok: false,
          code: "INVALID_MESSAGE",
          message: `\`imitation_submitted\` has invalid ${describeFeaturesError(features.error)}`,
        };
      }
      const { roundId } = payload;
      return {
        ok: true,
        message: { type: "imitation_submitted", payload: { roundId, features: features.data } },
      };
    }
    case "guess":
      if (
        isRecord(payload) &&
        typeof payload.roundId === "string" &&
        Number.isInteger(payload.choice)
      ) {
        const { roundId, choice } = payload as { roundId: string; choice: number };
        return { ok: true, message: { type: "guess", payload: { roundId, choice } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`guess` requires a string `payload.roundId` and an integer `payload.choice`",
      };
    default:
      return { ok: false, code: "INVALID_MESSAGE", message: `Unknown message type: ${data.type}` };
  }
}

export function serialize(message: ServerMessage | AccountServerMessage): string {
  return JSON.stringify(message);
}
