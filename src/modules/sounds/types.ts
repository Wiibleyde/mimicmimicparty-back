import type { AnalysisError } from "./analysis";
import type { SoundSummary } from "./repository";

export type NewSoundInput = {
  file: Blob;
  name: string;
  aliases: string[];
  category: string | null;
};

export type SoundView = Omit<SoundSummary, "originalKey" | "playbackKey"> & {
  playbackUrl: string;
};

export type AddSoundError = AnalysisError | "FILE_TOO_LARGE" | "NAME_TAKEN";

export type AddSoundResult = { ok: true; sound: SoundView } | { ok: false; code: AddSoundError };

export type UpdateSoundResult =
  | { ok: true; sound: SoundView }
  | { ok: false; code: "SOUND_NOT_FOUND" | "NAME_TAKEN" };

export type RegenerateFeaturesError = AnalysisError | "SOUND_NOT_FOUND";

export type RegenerateFeaturesResult =
  | { ok: true; sound: SoundView }
  | { ok: false; code: RegenerateFeaturesError };
