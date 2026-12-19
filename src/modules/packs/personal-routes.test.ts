import { describe, expect, test } from "bun:test";
import { limits } from "../../lib/limits";
import { createPack, LIBRARY_SOUND, personalPacksSetup } from "./personal-fixtures";

describe("packs personnels", () => {
  test("exige une session", async () => {
    const { app } = personalPacksSetup();
    expect((await app.request("/me/packs")).status).toBe(401);
    expect((await app.request("/me/shared-packs")).status).toBe(401);
  });

  test("crée un pack privé et vide, refuse un nom déjà pris par le même compte", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const res = await alice.call("POST", "/me/packs", { name: "Mes sons" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      name: "Mes sons",
      visibility: "PRIVATE",
      shareCode: null,
      soundIds: [],
      previewUrl: null,
    });
    expect((await alice.call("POST", "/me/packs", { name: "Mes sons" })).status).toBe(409);
    expect((await bob.call("POST", "/me/packs", { name: "Mes sons" })).status).toBe(201);
  });

  test(`refuse plus de ${limits.personalPacksMax} packs par compte`, async () => {
    const { player } = personalPacksSetup();
    const alice = await player("Alice");
    for (let i = 0; i < limits.personalPacksMax; i++) await createPack(alice, `Pack ${i}`);
    const res = await alice.call("POST", "/me/packs", { name: "Un de trop" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "TOO_MANY_PACKS" } });
  });

  test("ajoute et retire des sons de la bibliothèque ou à soi, pas ceux d'un autre", async () => {
    const { player, ownSound } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = await createPack(alice);
    const mine = ownSound(alice);
    const path = `/me/packs/${id}/sounds`;

    const added = await alice.call("PUT", path, { soundIds: [mine, LIBRARY_SOUND] });
    expect(await added.json()).toMatchObject({
      soundIds: [mine, LIBRARY_SOUND],
      activeSoundCount: 2,
      previewUrl: `/sounds/${mine}/playback.mp3`,
    });
    const removed = await alice.call("PUT", path, { soundIds: [LIBRARY_SOUND] });
    expect(await removed.json()).toMatchObject({ soundIds: [LIBRARY_SOUND] });

    const foreign = await alice.call("PUT", path, { soundIds: [ownSound(bob)] });
    expect(foreign.status).toBe(422);
    expect(await foreign.json()).toMatchObject({ error: { code: "UNKNOWN_SOUNDS" } });
    const tooMany = Array.from({ length: limits.personalPackSoundsMax + 1 }, () =>
      crypto.randomUUID(),
    );
    expect((await alice.call("PUT", path, { soundIds: tooMany })).status).toBe(400);
  });

  test("répond UNKNOWN_SOUNDS si un son disparaît entre la vérification et l'écriture", async () => {
    const { player, repository } = personalPacksSetup();
    const alice = await player("Alice");
    const { id } = await createPack(alice);
    repository.setSounds = async () => "UNKNOWN_SOUNDS";
    const res = await alice.call("PUT", `/me/packs/${id}/sounds`, { soundIds: [LIBRARY_SOUND] });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { code: "UNKNOWN_SOUNDS" } });
  });

  test("renomme, change la visibilité, liste et supprime", async () => {
    const { player } = personalPacksSetup();
    const alice = await player("Alice");
    const { id } = await createPack(alice);
    await createPack(alice, "Autre");
    expect((await alice.call("PATCH", `/me/packs/${id}`, { name: "Autre" })).status).toBe(409);
    const patched = await alice.call("PATCH", `/me/packs/${id}`, {
      name: "Amis",
      visibility: "FRIENDS",
    });
    expect(await patched.json()).toMatchObject({ name: "Amis", visibility: "FRIENDS" });
    expect((await alice.call("PATCH", `/me/packs/${id}`, {})).status).toBe(400);

    const list = (await (await alice.call("GET", "/me/packs")).json()) as {
      packs: { name: string }[];
    };
    expect(list.packs.map((p) => p.name)).toEqual(["Amis", "Autre"]);

    expect((await alice.call("DELETE", `/me/packs/${id}`)).status).toBe(204);
    expect((await alice.call("GET", `/me/packs/${id}`)).status).toBe(404);
  });

  test("un autre compte ne voit ni ne modifie le pack", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = await createPack(alice);
    for (const [method, path, body] of [
      ["GET", `/me/packs/${id}`, undefined],
      ["PATCH", `/me/packs/${id}`, { name: "Volé" }],
      ["PUT", `/me/packs/${id}/sounds`, { soundIds: [] }],
      ["POST", `/me/packs/${id}/share-code`, undefined],
      ["DELETE", `/me/packs/${id}/share-code`, undefined],
      ["DELETE", `/me/packs/${id}`, undefined],
    ] as const) {
      const res = await bob.call(method, path, body);
      expect(res.status).toBe(404);
    }
    expect((await alice.call("GET", `/me/packs/${id}`)).status).toBe(200);
  });
});
