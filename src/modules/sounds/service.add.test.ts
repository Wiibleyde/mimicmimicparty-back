import { describe, expect, test } from "bun:test";
import type { AudioProcessor } from "../../infra/audio";
import { FfmpegError } from "../../infra/ffmpeg";
import type { Storage } from "../../infra/storage";
import { createMemoryStorage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { createMemorySoundRepository } from "./memory-repository";
import type { SoundRepository } from "./repository";
import { beep, fakeAudio, input, setup, tone } from "./service-fixtures";
import type { AddSoundError } from "./types";

describe("sound service : ajout", () => {
  test("garde l'extension du format réel du fichier", async () => {
    const { service, storage } = setup(
      fakeAudio({ probe: async () => ({ format: "flac", durationMs: 1000 }) }),
    );
    await service.add(input);
    expect(await storage.exists("sounds/sound-1/original.flac")).toBe(true);
  });

  test("enregistre l'empreinte SHA-256 du fichier", async () => {
    const { service } = setup();
    await service.add(input);
    const riffSha256 = "a40ff3d5900fb7698b8c865041347cb49eccedc8f93945f89629ad104aaecce4";
    expect(await service.hasFileHash(riffSha256)).toBe(true);
    expect(await service.hasFileHash("0".repeat(64))).toBe(false);
  });

  test("refuse un fichier de plus de 5 Mio sans l'analyser", async () => {
    let probed = false;
    const { service } = setup(
      fakeAudio({
        probe: async () => {
          probed = true;
          return null;
        },
      }),
    );
    const file = new Blob([new Uint8Array(limits.soundMaxBytes + 1)]);
    expect(await service.add({ ...input, file })).toEqual({ ok: false, code: "FILE_TOO_LARGE" });
    expect(probed).toBe(false);
  });

  test.each<[string, AudioProcessor, AddSoundError]>([
    ["un fichier illisible", fakeAudio({ probe: async () => null }), "INVALID_AUDIO"],
    [
      "un format hors liste",
      fakeAudio({ probe: async () => ({ format: "mov,mp4,m4a,3gp,3g2,mj2", durationMs: 1000 }) }),
      "UNSUPPORTED_FORMAT",
    ],
    [
      "un son de plus de 15 s",
      fakeAudio({ probe: async () => ({ format: "mp3", durationMs: 15_001 }) }),
      "SOUND_TOO_LONG",
    ],
    [
      "un fichier que ffmpeg ne décode pas",
      fakeAudio({
        decodeToPcm: async () => {
          throw new FfmpegError("ffmpeg exited with 1");
        },
      }),
      "INVALID_AUDIO",
    ],
    [
      "un son muet, sans le transcoder",
      fakeAudio({
        decodeToPcm: async () => new Float32Array(16_000),
        transcodeForPlayback: async () => {
          throw new FfmpegError("lame: calc_energy: Assertion `el >= 0' failed");
        },
      }),
      "SILENT_SOUND",
    ],
    [
      "un son dont l'en-tête annonce une durée fausse",
      fakeAudio({ decodeToPcm: async () => tone(16) }),
      "SOUND_TOO_LONG",
    ],
    [
      "un son audible sans aucune note",
      fakeAudio({ decodeToPcm: async () => tone(4, (t) => 0.5 * (t / 4)) }),
      "NO_ONSET",
    ],
  ])("refuse %s", async (_, audio, code) => {
    const { service, storage } = setup(audio);
    expect(await service.add(input)).toEqual({ ok: false, code });
    expect(await storage.exists("sounds/sound-1/playback.mp3")).toBe(false);
  });

  test("coupe le décodage et le transcodage juste au-delà de 15 s", async () => {
    const limitsSeen: number[] = [];
    const { service } = setup(
      fakeAudio({
        decodeToPcm: async (_, maxDurationMs) => {
          limitsSeen.push(maxDurationMs);
          return beep();
        },
        transcodeForPlayback: async (_, maxDurationMs) => {
          limitsSeen.push(maxDurationMs);
          return new ArrayBuffer(3);
        },
      }),
    );
    await service.add(input);
    expect(limitsSeen).toEqual([15_500, 15_500]);
  });

  test("supprime l'original si l'envoi du MP3 de lecture échoue", async () => {
    const memory = createMemoryStorage();
    const storage: Storage = {
      ...memory,
      upload: async (key, data, type) => {
        if (key.endsWith("playback.mp3")) throw new Error("garage down");
        await memory.upload(key, data, type);
      },
    };
    const { service } = setup(fakeAudio(), createMemorySoundRepository(), storage);
    await expect(service.add(input)).rejects.toThrow("garage down");
    expect(await memory.exists("sounds/sound-1/original.wav")).toBe(false);
  });

  test("supprime les fichiers envoyés si l'insertion en base échoue", async () => {
    const failing: SoundRepository = {
      ...createMemorySoundRepository(),
      create: async () => {
        throw new Error("database down");
      },
    };
    const { service, storage } = setup(fakeAudio(), failing);
    await expect(service.add(input)).rejects.toThrow("database down");
    expect(await storage.exists("sounds/sound-1/original.wav")).toBe(false);
    expect(await storage.exists("sounds/sound-1/playback.mp3")).toBe(false);
  });

  test("refuse un nom déjà pris, sans tenir compte de la casse", async () => {
    let probed = false;
    const { service } = setup(
      fakeAudio({
        probe: async () => {
          probed = true;
          return { format: "wav", durationMs: 1000 };
        },
      }),
    );
    await service.add(input);
    probed = false;
    expect(await service.add({ ...input, name: "CHAT" })).toEqual({
      ok: false,
      code: "NAME_TAKEN",
    });
    expect(probed).toBe(false);
  });
});
