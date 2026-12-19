import type { GameModeId, GameState } from "../core/types";
import type { VoiceChatMode } from "../core/voice-policy";
import type { SoundFeatures } from "../scoring/features";

export const PLAYER_COLORS = [
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "chart-6",
  "chart-7",
  "chart-8",
] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
export const DEFAULT_PLAYER_COLOR: PlayerColor = "chart-1";

export type PlayerAccount = { userId: string; avatarUrl: string | null };

export type Player = {
  id: string;
  nickname: string;
  color: PlayerColor;
  userId: string | null;
  avatarUrl: string | null;
  lobbyReady: boolean;
  connected: boolean;
  /** Coupé du chat vocal par l'hôte ou un modérateur. */
  voiceMuted: boolean;
  /** Caméra allumée par le joueur, montrée seulement à son tour. */
  cameraOn: boolean;
};

export type RoomSettings = { packIds: string[]; mode: GameModeId; voiceChatMode: VoiceChatMode };

export type Spectator = { id: string; nickname: string | null; connected: boolean };

export type Room = {
  code: string;
  hostId: string;
  capacity: number;
  players: Player[];
  /** Par jeton de session, dans l'ordre d'arrivée. */
  spectators: Map<string, Spectator>;
  overlay: { token: string; connectedIds: Set<string> };
  settings: RoomSettings;
  game: GameState;
  phaseTimer?: ReturnType<typeof setTimeout>;
  playback?: { roundId: string; startAt: number; playedAt: Map<string, number> };
  takeAudio?: { roundId: string; playerIds: Set<string> };
  references: ReadonlyMap<string, SoundFeatures>;
  /** Noms des sons proposés en Son mystère, révélés seulement aux devineurs puis aux résultats. */
  soundNames: ReadonlyMap<string, string>;
};

export type Session = { code: string; playerId: string };

export type Admission = { room: Room; playerId: string; token: string; sessionToken: string };

export type PackRefusal = "PACK_UNAVAILABLE" | "PACK_LOCKED";

export type SoundPool = { ok: true; soundIds: string[] } | { ok: false; code: PackRefusal };

export type SoundCatalog = {
  soundPool(packIds: readonly string[] | undefined, hostUserId: string | null): Promise<SoundPool>;
  referenceFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>>;
  soundNames(ids: readonly string[]): Promise<Map<string, string>>;
};
