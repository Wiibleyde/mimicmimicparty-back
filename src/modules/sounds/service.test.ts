import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { createMemorySoundRepository } from "./memory-repository";
import { createSoundService } from "./service";
import { ALL, fakeAudio, input, setup } from "./service-fixtures";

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
    const stored = {
      name: "x",
      aliases: [],
      category: null,
      originalKey: "o",
      playbackKey: "p",
      fileHash: "h",
      ownerId: null,
    };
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
    const {
      items: [sound],
    } = await service.list({}, ALL);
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
