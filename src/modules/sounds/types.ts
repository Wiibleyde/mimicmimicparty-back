import type { AnalysisError } from "./analysis";
import type { SoundSummary } from "./repository";

export type NewSoundInput = {
  file: Blob;
  name: string;
  aliases: string[];
  category: string | null;
};

export type OwnedSoundInput = Pick<NewSoundInput, "file" | "name">;

export type SoundView = Omit<SoundSummary, "originalKey" | "playbackKey"> & {
  playbackUrl: string;
};

type SoundFileError = AnalysisError | "FILE_TOO_LARGE";

export type AddSoundError = SoundFileError | "NAME_TAKEN";

export type AddSoundResult<E extends AddSoundError = AddSoundError> =
  | { ok: true; sound: SoundView }
  | { ok: false; code: E };

export type AddOwnedSoundResult = AddSoundResult<SoundFileError>;

export type OwnedSoundError = SoundFileError | "ACCOUNT_MUTED" | "TOO_MANY_SOUNDS";

export type DeleteOwnedSoundError = "SOUND_NOT_FOUND" | "SOUND_REPORTED";

export type DeleteOwnedSoundResult = { ok: true } | { ok: false; code: DeleteOwnedSoundError };

export type UpdateSoundResult =
  | { ok: true; sound: SoundView }
  | { ok: false; code: "SOUND_NOT_FOUND" | "NAME_TAKEN" };

export type RegenerateFeaturesError = AnalysisError | "SOUND_NOT_FOUND";

export type RegenerateFeaturesResult =
  | { ok: true; sound: SoundView }
  | { ok: false; code: RegenerateFeaturesError };
