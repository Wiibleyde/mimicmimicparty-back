import { afterEach, describe, expect, test } from "bun:test";
import { app } from "../../http/app";
import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage } from "../../infra/storage";
import { env } from "../../lib/env";
import { limits } from "../../lib/limits";
import { createMemorySoundRepository } from "./repository";
import { createSoundRoutes, parseAliases } from "./routes";
import { createSoundService } from "./service";

const KEY = "test-admin-key";
const auth = { Authorization: `Bearer ${KEY}` };

const beep = Float32Array.from({ length: 16_000 }, (_, i) =>
  i >= 1600 && i < 6400 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000) : 0,
);

function routes(
  probe: AudioProcessor["probe"] = async () => ({ format: "wav", durationMs: 1000 }),
) {
  const service = createSoundService({
    repository: createMemorySoundRepository(),
    storage: createMemoryStorage(),
    audio: {
      probe,
      decodeToPcm: async () => beep,
      transcodeForPlayback: async () => new ArrayBuffer(3),
    },
  });
  return createSoundRoutes({ service, adminApiKey: () => KEY });
}

function form(fields: Record<string, string | Blob>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return body;
}

const wav = new Blob(["RIFF"], { type: "audio/wav" });

type Sound = {
  id: string;
  name: string;
  aliases: string[];
  category: string | null;
  active: boolean;
};

async function addSound(router = routes(), fields: Record<string, string | Blob> = {}) {
  const res = await router.request("/admin/sounds", {
    method: "POST",
    headers: auth,
    body: form({ file: wav, name: "Chat", ...fields }),
  });
  return { res, router };
}

function patch(router: ReturnType<typeof routes>, id: string, body: unknown) {
  return router.request(`/admin/sounds/${id}`, {
    method: "PATCH",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("clé admin", () => {
  test("répond 404 quand ADMIN_API_KEY n'est pas configurée", async () => {
    const router = createSoundRoutes({
      service: createSoundService({
        repository: createMemorySoundRepository(),
        storage: createMemoryStorage(),
        audio: {} as AudioProcessor,
      }),
      adminApiKey: () => undefined,
    });
    const res = await router.request("/admin/sounds", { headers: auth });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  test.each<Record<string, string>>([
    {},
    { Authorization: "Bearer mauvaise-cle" },
    { Authorization: KEY },
  ])("répond 401 avec l'en-tête %p", async (headers) => {
    const res = await routes().request("/admin/sounds", { headers });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  test("accepte le schéma bearer quelle que soit sa casse", async () => {
    const res = await routes().request("/admin/sounds", {
      headers: { Authorization: `bearer ${KEY}` },
    });
    expect(res.status).toBe(200);
  });
});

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

describe("GET /sounds/{id}/playback.mp3", () => {
  test("sert le MP3 de lecture sans clé, avec un cache long", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const playback = await router.request(playbackUrl);
    expect(playback.status).toBe(200);
    expect(playback.headers.get("content-type")).toBe("audio/mpeg");
    expect(playback.headers.get("cache-control")).toContain("immutable");
    expect(playback.headers.get("accept-ranges")).toBe("bytes");
    expect(playback.headers.get("content-length")).toBe("3");
    expect((await playback.arrayBuffer()).byteLength).toBe(3);
  });

  test("sert une plage demandée par Range en 206", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const partial = await router.request(playbackUrl, { headers: { Range: "bytes=1-" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 1-2/3");
    expect(partial.headers.get("content-length")).toBe("2");
    expect((await partial.arrayBuffer()).byteLength).toBe(2);
  });

  test("répond 416 à une plage hors du fichier", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const outside = await router.request(playbackUrl, { headers: { Range: "bytes=10-" } });
    expect(outside.status).toBe(416);
    expect(outside.headers.get("content-range")).toBe("bytes */3");
  });

  test("renvoie 404 SOUND_NOT_FOUND pour un son inconnu", async () => {
    const res = await routes().request(`/sounds/${crypto.randomUUID()}/playback.mp3`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "SOUND_NOT_FOUND" } });
  });

  test("refuse un id qui n'est pas un UUID", async () => {
    const res = await routes().request("/sounds/..%2F..%2Fsecret/playback.mp3");
    expect(res.status).toBe(400);
  });
});

describe("app", () => {
  const original = env.adminApiKey;
  afterEach(() => {
    env.adminApiKey = original;
  });

  test("ne lit pas le corps d'un ajout sans clé valide", async () => {
    env.adminApiKey = KEY;
    const res = await app.request("/admin/sounds", {
      method: "POST",
      body: form({
        file: new Blob([new Uint8Array(limits.soundMaxBytes + 128 * 1024)]),
        name: "Chat",
      }),
    });
    expect(res.status).toBe(401);
  });

  test("applique la limite globale à une variante du chemin d'ajout", async () => {
    env.adminApiKey = KEY;
    const res = await app.request("/admin/sounds/", {
      method: "POST",
      headers: auth,
      body: form({ file: new Blob([new Uint8Array(32 * 1024)]), name: "Chat" }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });

  test("autorise la lecture des sons depuis une autre origine (CORP)", async () => {
    const sound = await app.request("/sounds/pas-un-uuid/playback.mp3");
    expect(sound.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    const api = await app.request("/health");
    expect(api.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  test("garde la limite globale de 16 Kio sur les autres routes admin", async () => {
    env.adminApiKey = KEY;
    const res = await app.request(`/admin/sounds/${crypto.randomUUID()}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "a".repeat(limits.bodyMaxBytes) }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });
});

describe("parseAliases", () => {
  test("découpe, nettoie et dédoublonne", () => {
    expect(parseAliases(" a, b,,a ")).toEqual(["a", "b"]);
    expect(parseAliases(undefined)).toEqual([]);
  });
});
