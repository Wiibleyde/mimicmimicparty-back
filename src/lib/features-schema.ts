import { z } from "zod";
import {
  FEATURES_SAMPLE_RATE,
  FEATURES_VERSION,
  MIN_ONSET_GAP_MS,
  type SoundFeatures,
} from "../game/scoring/features";
import { limits } from "./limits";

const MIN_MIDI = 0;
const MAX_MIDI = 127;

export const featuresSchema: z.ZodType<SoundFeatures> = z
  .object({
    version: z.literal(FEATURES_VERSION),
    sampleRate: z.literal(FEATURES_SAMPLE_RATE),
    hopMs: z.union([z.literal(10), z.literal(20)]),
    durationMs: z.number().positive().max(limits.takeMaxDurationMs),
    pitch: z.array(z.number().min(MIN_MIDI).max(MAX_MIDI).nullable()),
    onsets: z.array(z.number().min(0)),
  })
  .superRefine((features, ctx) => {
    const maxFrames = Math.floor(features.durationMs / features.hopMs) + 1;
    if (features.pitch.length > maxFrames) {
      ctx.addIssue({
        code: "custom",
        path: ["pitch"],
        message: `must have at most ${maxFrames} values for ${features.durationMs} ms`,
      });
    }
    if (features.onsets.length > maxFrames) {
      ctx.addIssue({
        code: "custom",
        path: ["onsets"],
        message: `must have at most ${maxFrames} values for ${features.durationMs} ms`,
      });
    }
    features.onsets.forEach((onset, i) => {
      if (onset > features.durationMs) {
        ctx.addIssue({ code: "custom", path: ["onsets", i], message: "must be <= durationMs" });
      }
      if (i > 0 && onset <= (features.onsets[i - 1] ?? 0)) {
        ctx.addIssue({
          code: "custom",
          path: ["onsets", i],
          message: "must be strictly increasing",
        });
      } else if (i > 0 && onset - (features.onsets[i - 1] ?? 0) < MIN_ONSET_GAP_MS) {
        ctx.addIssue({
          code: "custom",
          path: ["onsets", i],
          message: `must be at least ${MIN_ONSET_GAP_MS} ms after the previous onset`,
        });
      }
    });
  });

export function describeFeaturesError(error: z.ZodError): string {
  const [issue] = error.issues;
  if (!issue) return "invalid features";
  return `features.${issue.path.join(".")}: ${issue.message}`.replace(/\.:/, ":");
}
