import { describe, expect, test } from "bun:test";
import { AudioError, type AudioProcessor } from "../../infra/audio";
import { createMemoryStorage, type Storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { createMemorySoundRepository, type SoundRepository } from "./repository";
import { type AddSoundError, createSoundService } from "./service";

function beep(startMs = 100): Float32Array {
  return Float32Array.from({ length: 16_000 }, (_, i) =>
    i >= startMs * 16 && i < (startMs + 300) * 16
      ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000)
      : 0,
  );
}

const tone = (seconds: number, gain: (t: number) => number = () => 0.5) =>
  Float32Array.from(
    { length: seconds * 16_000 },
    (_, i) => gain(i / 16_000) * Math.sin((2 * Math.PI * 440 * i) / 16_000),
  );

function fakeAudio(overrides: Partial<AudioProcessor> = {}): AudioProcessor {
  return {
    probe: async () => ({ format: "wav", durationMs: 1000 }),
    decodeToPcm: async () => beep(),
    transcodeForPlayback: async () => new Uint8Array([1, 2, 3]).buffer,
    ...overrides,
  };
}

function setup(
  audio = fakeAudio(),
  repository: SoundRepository = createMemorySoundRepository(),
  storage: Storage = createMemoryStorage(),
) {
  const service = createSoundService({ repository, storage, audio, newId: () => "sound-1" });
  return { service, storage, repository };
}

const input = {
  file: new Blob(["RIFF"], { type: "audio/wav" }),
  name: "Chat",
  aliases: ["miaou"],
  category: "animaux",
};

describe("sound service", () => {
  test("ajoute un son : fichiers dans le stockage, features en base", async () => {
    const repository = createMemorySoundRepository();
    const { service, storage } = setup(fakeAudio(), repository);
    const result = await service.add(input);
    expect(result).toMatchObject({
      ok: true,
      sound: {
        id: "sound-1",
        name: "Chat",
        aliases: ["miaou"],
        category: "animaux",
        durationMs: 1000,
        featuresVersion: 1,
        active: true,
        playbackUrl: "/sounds/sound-1/playback.mp3",
      },
    });
    expect(await storage.exists("sounds/sound-1/original.wav")).toBe(true);
    expect(await storage.exists("sounds/sound-1/playback.mp3")).toBe(true);
    const onsets = repository.features("sound-1")?.onsets ?? [];
    expect(onsets).toHaveLength(1);
    expect(Math.abs((onsets[0] ?? 0) - 100)).toBeLessThanOrEqual(15);
  });

  test("donne les features de référence des sons demandés qui existent", async () => {
    const repository = createMemorySoundRepository();
    const { service } = setup(fakeAudio(), repository);
    await service.add(input);
    const references = await service.referenceFeatures(["sound-1", "missing"]);
    expect([...references.keys()]).toEqual(["sound-1"]);
    expect(references.get("sound-1")).toEqual(repository.features("sound-1"));
  });

  test("ignore les features de référence corrompues ou d'une autre version", async () => {
    const repository = createMemorySoundRepository();
    const { service } = setup(fakeAudio(), repository);
    await service.add(input);
    const features = repository.features("sound-1");
    if (!features) throw new Error("missing features");
    const stored = { name: "x", aliases: [], category: null, originalKey: "o", playbackKey: "p" };
    await repository.create({
      ...stored,
      id: "corrupted",
      durationMs: 1000,
      features: { ...features, onsets: [500, 100] },
      featuresVersion: 1,
    });
    await repository.create({
      ...stored,
      id: "outdated",
      durationMs: 1000,
      features,
      featuresVersion: 0,
    });
    const references = await service.referenceFeatures(["sound-1", "corrupted", "outdated"]);
    expect([...references.keys()]).toEqual(["sound-1"]);
  });

  test("garde l'extension du format réel du fichier", async () => {
    const { service, storage } = setup(
      fakeAudio({ probe: async () => ({ format: "flac", durationMs: 1000 }) }),
    );
    await service.add(input);
    expect(await storage.exists("sounds/sound-1/original.flac")).toBe(true);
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
          throw new AudioError("ffmpeg exited with 1");
        },
      }),
      "INVALID_AUDIO",
    ],
    [
      "un son muet, sans le transcoder",
      fakeAudio({
        decodeToPcm: async () => new Float32Array(16_000),
        transcodeForPlayback: async () => {
          throw new AudioError("lame: calc_energy: Assertion `el >= 0' failed");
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

  test("refuse de renommer un son avec le nom d'un autre, pas avec le sien", async () => {
    let id = 0;
    const service = createSoundService({
      repository: createMemorySoundRepository(),
      storage: createMemoryStorage(),
      audio: fakeAudio(),
      newId: () => `sound-${++id}`,
    });
    await service.add(input);
    await service.add({ ...input, name: "Chien" });
    expect(await service.update("sound-2", { name: "chat" })).toEqual({
      ok: false,
      code: "NAME_TAKEN",
    });
    expect(await service.update("sound-1", { name: "CHAT" })).toMatchObject({ ok: true });
  });

  test("liste les sons sans les clés de stockage", async () => {
    const { service } = setup();
    await service.add(input);
    const [sound] = await service.list();
    expect(sound).toMatchObject({ id: "sound-1", name: "Chat" });
    expect(sound).not.toHaveProperty("originalKey");
    expect(sound).not.toHaveProperty("features");
  });

  test("modifie et désactive un son", async () => {
    const { service } = setup();
    await service.add(input);
    expect(await service.update("sound-1", { name: "Chaton", active: false })).toMatchObject({
      ok: true,
      sound: { name: "Chaton", aliases: ["miaou"], active: false },
    });
  });

  test("liste les ids des sons actifs seulement", async () => {
    const ids = ["sound-1", "sound-2"];
    const service = createSoundService({
      repository: createMemorySoundRepository(),
      storage: createMemoryStorage(),
      audio: fakeAudio(),
      newId: () => ids.shift() ?? "",
    });
    await service.add(input);
    await service.add({ ...input, name: "Chien" });
    await service.update("sound-1", { active: false });
    expect(await service.activeSoundIds()).toEqual(["sound-2"]);
  });

  test("renvoie null pour un son inconnu", async () => {
    const { service } = setup();
    expect(await service.update("absent", { active: false })).toEqual({
      ok: false,
      code: "SOUND_NOT_FOUND",
    });
  });

  test("lit le MP3 de lecture d'un son", async () => {
    const { service } = setup();
    await service.add(input);
    const playback = await service.playback("sound-1");
    expect(playback?.size).toBe(3);
    expect(await playback?.slice(1, 3).bytes()).toEqual(new Uint8Array([2, 3]));
    expect(await service.playback("absent")).toBeNull();
  });
});
