import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage, type Storage } from "../../infra/storage";
import { createMemorySoundRepository } from "./memory-repository";
import type { SoundRepository } from "./repository";
import { createSoundService } from "./service";

export function beep(startMs = 100): Float32Array {
  return Float32Array.from({ length: 16_000 }, (_, i) =>
    i >= startMs * 16 && i < (startMs + 300) * 16
      ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000)
      : 0,
  );
}

export const tone = (seconds: number, gain: (t: number) => number = () => 0.5) =>
  Float32Array.from(
    { length: seconds * 16_000 },
    (_, i) => gain(i / 16_000) * Math.sin((2 * Math.PI * 440 * i) / 16_000),
  );

export function fakeAudio(overrides: Partial<AudioProcessor> = {}): AudioProcessor {
  return {
    probe: async () => ({ format: "wav", durationMs: 1000 }),
    decodeToPcm: async () => beep(),
    transcodeForPlayback: async () => new Uint8Array([1, 2, 3]).buffer,
    ...overrides,
  };
}

export function setup(
  audio = fakeAudio(),
  repository: SoundRepository = createMemorySoundRepository(),
  storage: Storage = createMemoryStorage(),
) {
  const service = createSoundService({ repository, storage, audio, newId: () => "sound-1" });
  return { service, storage, repository };
}

export const input = {
  file: new Blob(["RIFF"], { type: "audio/wav" }),
  name: "Chat",
  aliases: ["miaou"],
  category: "animaux",
};

export const ALL = { page: 1, pageSize: 100 };
