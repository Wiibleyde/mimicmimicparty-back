import type { AudioProcessor } from "../../infra/audio";
import { withTempFile } from "../../infra/ffmpeg";
import type { Storage } from "../../infra/storage";
import { analyzeSound } from "./analysis";
import type { SoundRepository, SoundSummary } from "./repository";
import type { RegenerateFeaturesError } from "./types";

export async function regenerateFeatures(
  {
    repository,
    storage,
    audio,
  }: { repository: SoundRepository; storage: Storage; audio: AudioProcessor },
  id: string,
): Promise<{ ok: true; sound: SoundSummary } | { ok: false; code: RegenerateFeaturesError }> {
  const sound = await repository.findById(id);
  const original = sound && (await storage.read(sound.originalKey));
  if (!original) return { ok: false, code: "SOUND_NOT_FOUND" };

  const analysis = await withTempFile(original.slice(0, original.size), (path) =>
    analyzeSound(audio, path),
  );
  if (!analysis.ok) return analysis;
  const { features } = analysis;
  const updated = await repository.updateFeatures(id, {
    features,
    featuresVersion: features.version,
    durationMs: features.durationMs,
  });
  return updated ? { ok: true, sound: updated } : { ok: false, code: "SOUND_NOT_FOUND" };
}
