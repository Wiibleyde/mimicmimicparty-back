import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { createMemorySoundRepository } from "./memory-repository";
import { createSoundService } from "./service";
import { ALL, fakeAudio, input } from "./service-fixtures";

const PACK = { id: "pack-1", name: "Animaux" };

async function catalog() {
  const ids = ["sound-1", "sound-2", "sound-3"];
  const repository = createMemorySoundRepository();
  const service = createSoundService({
    repository,
    storage: createMemoryStorage(),
    audio: fakeAudio(),
    newId: () => ids.shift() ?? "",
  });
  await service.add(input);
  await service.add({ ...input, name: "Porte", category: "objets" });
  await service.add({ ...input, name: "Chien", category: null });
  await service.update("sound-2", { active: false });
  repository.setPacks("sound-1", [PACK]);
  return service;
}

const names = async (promise: ReturnType<Awaited<ReturnType<typeof catalog>>["list"]>) =>
  (await promise).items.map((sound) => sound.name);

describe("sound service list", () => {
  test("pagine du plus récent au plus ancien et donne le total", async () => {
    const service = await catalog();
    const page = await service.list({}, { page: 2, pageSize: 2 });
    expect(page.items.map((sound) => sound.name)).toEqual(["Chat"]);
    expect(page.total).toBe(3);
  });

  test("filtre par état, catégorie et pack", async () => {
    const service = await catalog();
    expect(await names(service.list({ active: false }, ALL))).toEqual(["Porte"]);
    expect(await names(service.list({ category: "animaux" }, ALL))).toEqual(["Chat"]);
    expect(await names(service.list({ packId: PACK.id }, ALL))).toEqual(["Chat"]);
    expect(await names(service.list({ active: true, category: "objets" }, ALL))).toEqual([]);
  });

  test("expose les packs de chaque son", async () => {
    const service = await catalog();
    const { items } = await service.list({ packId: PACK.id }, ALL);
    expect(items[0]?.packs).toEqual([PACK]);
  });

  test("liste les catégories distinctes de tous les sons", async () => {
    expect(await (await catalog()).categories()).toEqual(["animaux", "objets"]);
  });
});
