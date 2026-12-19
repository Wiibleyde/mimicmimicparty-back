import { activePlayerId } from "./chain-selectors";
import { revealedPlayerId } from "./selectors";
import type { GameState, Phase } from "./types";

export const VOICE_CHAT_MODES = ["off", "between_rounds", "always"] as const;
export type VoiceChatMode = (typeof VOICE_CHAT_MODES)[number];

/** Phases sans son à écouter, à imiter ni à révéler. `loading` n'y est pas : la coupure précède l'écoute. */
const OPEN_PHASES: Record<VoiceChatMode, readonly Phase[]> = {
  off: [],
  between_rounds: ["lobby", "results", "funny_vote", "finished"],
  always: ["lobby", "wheel", "voting", "results", "funny_vote", "finished"],
};

export function isVoiceOpen(
  voiceChatMode: VoiceChatMode,
  { phase, mode }: Pick<GameState, "phase" | "mode">,
): boolean {
  // En Son mystère, l'imitateur est connu dès la roue : personne ne parle avant les résultats.
  if (mode.id === "mystery" && phase === "wheel") return false;
  return OPEN_PHASES[voiceChatMode].includes(phase);
}

export type VoiceSource = "microphone" | "camera";

/**
 * Seul joueur dont la caméra peut être montrée : le maillon qui imite en Téléphone arabe, le joueur révélé
 * au reveal. Jamais en Son mystère, où l'imitateur pourrait montrer la réponse.
 */
export function cameraPlayerId(voiceChatMode: VoiceChatMode, game: GameState): string | null {
  const { phase, mode, round } = game;
  if (voiceChatMode === "off" || mode.id === "mystery" || !round) return null;
  if (phase === "reveal") return revealedPlayerId(round);
  return phase === "imitating" ? activePlayerId(game) : null;
}

/** Micro et caméra ont chacun leurs phases : ouvrir l'une n'ouvre jamais l'autre. */
export function publishableSources(
  voiceChatMode: VoiceChatMode,
  game: GameState,
  playerId: string,
): VoiceSource[] {
  const sources: VoiceSource[] = [];
  if (isVoiceOpen(voiceChatMode, game)) sources.push("microphone");
  if (cameraPlayerId(voiceChatMode, game) === playerId) sources.push("camera");
  return sources;
}
