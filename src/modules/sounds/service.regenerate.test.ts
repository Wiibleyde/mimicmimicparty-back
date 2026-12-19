import { describe, expect, test } from "bun:test";
import { createMemorySoundRepository } from "./memory-repository";
import { beep, fakeAudio, input, setup } from "./service-fixtures";

describe("sound service regenerateFeatures", () => {
  test("recalcule les features depuis le fichier original", async () => {
    const repository = createMemorySoundRepository();
    let start = 100;
    const { service } = setup(fakeAudio({ decodeToPcm: async () => beep(start) }), repository);
    await service.add(input);
    start = 500;
    const result = await service.regenerateFeatures("sound-1");
    expect(result).toMatchObject({ ok: true, sound: { id: "sound-1", name: "Chat" } });
    const onset = repository.features("sound-1")?.onsets[0] ?? 0;
    expect(Math.abs(onset - 500)).toBeLessThanOrEqual(15);
  });

  test("ne refait pas le MP3 de lecture", async () => {
    let transcodes = 0;
    const audio = fakeAudio({
      transcodeForPlayback: async () => {
        transcodes++;
        return new ArrayBuffer(3);
      },
    });
    const { service } = setup(audio);
    await service.add(input);
    expect((await service.regenerateFeatures("sound-1")).ok).toBe(true);
    expect(transcodes).toBe(1);
  });

  test("renvoie SOUND_NOT_FOUND pour un son inconnu", async () => {
    const { service } = setup();
    expect(await service.regenerateFeatures("absent")).toEqual({
      ok: false,
      code: "SOUND_NOT_FOUND",
    });
  });

  test("garde les features en place quand l'analyse échoue", async () => {
    const repository = createMemorySoundRepository();
    let silent = false;
    const audio = fakeAudio({
      decodeToPcm: async () => (silent ? new Float32Array(16_000) : beep()),
    });
    const { service } = setup(audio, repository);
    await service.add(input);
    const before = repository.features("sound-1");
    silent = true;
    expect(await service.regenerateFeatures("sound-1")).toEqual({
      ok: false,
      code: "SILENT_SOUND",
    });
    expect(repository.features("sound-1")).toEqual(before);
  });
});
