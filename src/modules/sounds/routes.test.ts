import { describe, expect, test } from "bun:test";
import { limits } from "../../lib/limits";
import { addSound, auth, patch, routes, type Sound } from "./routes-fixtures";

describe("POST /admin/sounds", () => {
  test("ajoute un son", async () => {
    const { res } = await addSound(routes(), {
      aliases: " miaou, matou,,miaou ",
      category: "animaux",
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Sound & { playbackUrl: string };
    expect(body).toMatchObject({
      name: "Chat",
      aliases: ["miaou", "matou"],
      category: "animaux",
      durationMs: 1000,
      featuresVersion: 1,
      active: true,
    });
    expect(body.playbackUrl).toBe(`/sounds/${body.id}/playback.mp3`);
    expect(body).not.toHaveProperty("features");
  });

  test("enregistre une catégorie vide comme absente", async () => {
    const { res } = await addSound(routes(), { category: " " });
    expect(((await res.json()) as Sound).category).toBeNull();
  });

  test.each([
    ["sans fichier", { file: "" }],
    ["sans nom", { name: " " }],
    ["avec trop d'alias", { aliases: Array.from({ length: 11 }, (_, i) => `a${i}`).join(",") }],
  ])("refuse un ajout %s", async (_, fields) => {
    const { res } = await addSound(routes(), fields);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });

  test.each([
    [{ format: "mov,mp4,m4a,3gp,3g2,mj2", durationMs: 1000 }, 415, "UNSUPPORTED_FORMAT"],
    [{ format: "mp3", durationMs: 16_000 }, 422, "SOUND_TOO_LONG"],
    [null, 422, "INVALID_AUDIO"],
  ])("traduit le résultat de l'analyse %p en %i", async (probe, status, code) => {
    const { res } = await addSound(routes(async () => probe));
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });

  test("refuse un corps de plus de 5 Mio avec un 413", async () => {
    const file = new Blob([new Uint8Array(limits.soundMaxBytes + 128 * 1024)]);
    const { res } = await addSound(routes(), { file });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "FILE_TOO_LARGE" } });
  });
});

describe("noms de son", () => {
  test("refuse en 409 l'ajout d'un nom déjà pris, casse ignorée", async () => {
    const { router } = await addSound();
    const { res } = await addSound(router, { name: "CHAT" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "NAME_TAKEN" } });
  });

  test("refuse en 409 le renommage vers le nom d'un autre son", async () => {
    const { router } = await addSound();
    const { res } = await addSound(router, { name: "Chien" });
    const { id } = (await res.json()) as Sound;
    const renamed = await patch(router, id, { name: "chat" });
    expect(renamed.status).toBe(409);
    expect(await renamed.json()).toMatchObject({ error: { code: "NAME_TAKEN" } });
  });
});

describe("GET /admin/sounds", () => {
  test("liste les sons ajoutés", async () => {
    const { router } = await addSound();
    const res = await router.request("/admin/sounds", { headers: auth });
    expect(res.status).toBe(200);
    const { sounds } = (await res.json()) as { sounds: Sound[] };
    expect(sounds.map((sound) => sound.name)).toEqual(["Chat"]);
  });
});

describe("GET /admin/sounds/{id}/features", () => {
  test("renvoie les features de référence du son", async () => {
    const { res, router } = await addSound();
    const { id } = (await res.json()) as Sound;
    const features = await router.request(`/admin/sounds/${id}/features`, { headers: auth });
    expect(features.status).toBe(200);
    const body = (await features.json()) as { features: { hopMs: number; onsets: number[] } };
    expect(body.features).toMatchObject({ version: 1, sampleRate: 16_000, hopMs: 10 });
    expect(body.features.onsets.length).toBeGreaterThan(0);
  });

  test("renvoie 404 SOUND_NOT_FOUND pour un id inconnu", async () => {
    const res = await routes().request(`/admin/sounds/${crypto.randomUUID()}/features`, {
      headers: auth,
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "SOUND_NOT_FOUND" } });
  });

  test("exige la clé admin", async () => {
    const res = await routes().request(`/admin/sounds/${crypto.randomUUID()}/features`);
    expect(res.status).toBe(401);
  });
});

describe("PATCH /admin/sounds/{id}", () => {
  test("modifie et désactive un son", async () => {
    const { res, router } = await addSound(routes(), { category: "animaux" });
    const { id } = (await res.json()) as Sound;
    const updated = await patch(router, id, { aliases: ["matou"], category: "", active: false });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      id,
      name: "Chat",
      aliases: ["matou"],
      category: null,
      active: false,
    });
  });

  test("renvoie 404 SOUND_NOT_FOUND pour un id inconnu", async () => {
    const res = await patch(routes(), crypto.randomUUID(), { active: false });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "SOUND_NOT_FOUND" } });
  });

  test("refuse un id qui n'est pas un UUID", async () => {
    const res = await patch(routes(), "42", { active: false });
    expect(res.status).toBe(400);
  });

  test("refuse une modification vide", async () => {
    const { res, router } = await addSound();
    const { id } = (await res.json()) as Sound;
    const empty = await patch(router, id, {});
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });
});
