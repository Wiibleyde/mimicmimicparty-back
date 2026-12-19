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
