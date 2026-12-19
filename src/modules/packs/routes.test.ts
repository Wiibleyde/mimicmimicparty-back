import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { fakeImages, PNG } from "../../testing/image-fixtures";
import { adminSetup } from "../admin/admin-fixtures";
import { postJson } from "../moderation/moderation-fixtures";
import { createMemoryPackRepository } from "./memory-repository";
import { createPackRoutes } from "./routes";
import { createPackService } from "./service";

const ACTIVE = "00000000-0000-4000-8000-0000000000e1";
const INACTIVE = "00000000-0000-4000-8000-0000000000e2";

async function setup() {
  const admin = await adminSetup();
  const sounds = new Map([
    [ACTIVE, { active: true }],
    [INACTIVE, { active: false }],
  ]);
  const storage = createMemoryStorage();
  const packs = createPackService({
    repository: createMemoryPackRepository(sounds),
    audit: admin.audit,
    storage,
    images: fakeImages(),
  });
  const router = createPackRoutes({ packs, auth: admin.auth });
  const send = (method: string, url: string, body: unknown) =>
    router.request(url, { ...postJson(admin.admin.headers, body), method });
  const create = async (name = "Animaux") => {
    const res = await send("POST", "/admin/packs", { name });
    return ((await res.json()) as { id: string }).id;
  };
  const uploadCover = (id: string, body: Uint8Array) =>
    router.request(`/admin/packs/${id}/cover`, {
      method: "PUT",
      headers: { ...admin.admin.headers, "Content-Type": "image/png" },
      body,
    });
  return { ...admin, router, send, create, sounds, storage, uploadCover };
}

describe("gestion des packs", () => {
  test("crée un pack vide et non publié, et refuse un nom déjà pris", async () => {
    const { send } = await setup();
    const res = await send("POST", "/admin/packs", { name: "Animaux" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ accessType: "FREE", published: false, soundIds: [] });
    expect((await send("POST", "/admin/packs", { name: "Animaux" })).status).toBe(409);
  });

  test("range les sons dans l'ordre donné et compte les actifs", async () => {
    const { send, create } = await setup();
    const id = await create();
    const res = await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [INACTIVE, ACTIVE] });
    expect(await res.json()).toMatchObject({ soundIds: [INACTIVE, ACTIVE], activeSoundCount: 1 });
  });

  test.each([
    [{ soundIds: [crypto.randomUUID()] }, 422],
    [{ soundIds: [ACTIVE, ACTIVE] }, 400],
  ])("refuse %p", async (body, status) => {
    const { send, create } = await setup();
    expect((await send("PUT", `/admin/packs/${await create()}/sounds`, body)).status).toBe(status);
  });

  test("ne publie un pack qu'avec un son actif, et ne le vide pas une fois publié", async () => {
    const { send, create } = await setup();
    const id = await create();
    await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [INACTIVE] });
    const empty = await send("PATCH", `/admin/packs/${id}`, { published: true });
    expect(await empty.json()).toMatchObject({ error: { code: "PACK_EMPTY" } });
    await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [ACTIVE] });
    expect(
      (await send("PATCH", `/admin/packs/${id}`, { published: true, accessType: "SHOP" })).status,
    ).toBe(200);
    expect((await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [INACTIVE] })).status).toBe(
      422,
    );
  });

  test("supprime un pack et audite chaque action", async () => {
    const { router, send, create, admin, auditEntries } = await setup();
    const id = await create();
    const res = await router.request(`/admin/packs/${id}`, {
      method: "DELETE",
      headers: admin.headers,
    });
    expect(res.status).toBe(204);
    expect((await send("PATCH", `/admin/packs/${id}`, { name: "x" })).status).toBe(404);
    expect(auditEntries.map((e) => e.action)).toEqual(["pack.delete", "pack.create"]);
  });

  test("réserve la gestion aux admins", async () => {
    const { router, moderator } = await setup();
    expect((await router.request("/admin/packs", { headers: moderator.headers })).status).toBe(403);
  });
});

test("GET /packs cache un pack publié dont tous les sons ont été désactivés", async () => {
  const { router, send, create, sounds } = await setup();
  const id = await create();
  await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [ACTIVE] });
  await send("PATCH", `/admin/packs/${id}`, { published: true });
  sounds.set(ACTIVE, { active: false });
  expect(await (await router.request("/packs")).json()).toEqual({ packs: [] });
});

test("GET /packs ne liste que les packs publiés, sans authentification", async () => {
  const { router, send, create } = await setup();
  const published = await create("Animaux");
  await create("Brouillon");
  await send("PUT", `/admin/packs/${published}/sounds`, { soundIds: [ACTIVE, INACTIVE] });
  await send("PATCH", `/admin/packs/${published}`, { published: true });
  const res = await router.request("/packs");
  expect(await res.json()).toEqual({
    packs: [
      {
        id: published,
        name: "Animaux",
        accessType: "FREE",
        soundCount: 1,
        coverUrl: null,
        previewUrl: `/sounds/${ACTIVE}/playback.mp3`,
      },
    ],
  });
});

describe("visuel de pack", () => {
  const coverKey = (url: string) => url.slice(1);

  test("convertit le visuel, le sert en public et l'expose dans GET /packs", async () => {
    const { router, send, create, uploadCover, auditEntries } = await setup();
    const id = await create();
    const res = await uploadCover(id, PNG);
    expect(res.status).toBe(200);
    const { coverUrl } = (await res.json()) as { coverUrl: string };
    expect(coverUrl).toMatch(/^\/pack-covers\/[0-9a-f-]{36}\.webp$/);
    const cover = await router.request(coverUrl);
    expect(cover.headers.get("Content-Type")).toBe("image/webp");
    expect(await cover.text()).toBe("RIFF....WEBP");
    await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [ACTIVE] });
    await send("PATCH", `/admin/packs/${id}`, { published: true });
    expect(await (await router.request("/packs")).json()).toMatchObject({ packs: [{ coverUrl }] });
    expect(auditEntries.map((e) => e.action)).toContain("pack.cover");
  });

  test("supprime l'ancien visuel au remplacement, au retrait et avec le pack", async () => {
    const { router, create, uploadCover, storage, admin } = await setup();
    const id = await create();
    const first = ((await (await uploadCover(id, PNG)).json()) as { coverUrl: string }).coverUrl;
    const second = ((await (await uploadCover(id, PNG)).json()) as { coverUrl: string }).coverUrl;
    expect(await storage.read(coverKey(first))).toBeNull();
    const removed = await router.request(`/admin/packs/${id}/cover`, {
      method: "DELETE",
      headers: admin.headers,
    });
    expect(await removed.json()).toMatchObject({ coverUrl: null });
    expect((await router.request(second)).status).toBe(404);
    const third = ((await (await uploadCover(id, PNG)).json()) as { coverUrl: string }).coverUrl;
    await router.request(`/admin/packs/${id}`, { method: "DELETE", headers: admin.headers });
    expect(await storage.read(coverKey(third))).toBeNull();
  });

  test.each([
    ["un format non supporté", new TextEncoder().encode("GIF89a......"), 415],
    ["un pack inconnu", PNG, 404],
  ])("refuse %s", async (_, body, status) => {
    const { create, uploadCover } = await setup();
    const id = status === 404 ? crypto.randomUUID() : await create();
    expect((await uploadCover(id, body)).status).toBe(status);
  });

  test("répond 404 au retrait du visuel d'un pack inconnu", async () => {
    const { router, admin } = await setup();
    const res = await router.request(`/admin/packs/${crypto.randomUUID()}/cover`, {
      method: "DELETE",
      headers: admin.headers,
    });
    expect(res.status).toBe(404);
  });
});

test("GET /packs prend l'aperçu sur le premier son actif dans l'ordre du pack", async () => {
  const { router, send, create, sounds } = await setup();
  const second = "00000000-0000-4000-8000-0000000000e3";
  sounds.set(second, { active: true });
  const id = await create();
  await send("PUT", `/admin/packs/${id}/sounds`, { soundIds: [INACTIVE, second, ACTIVE] });
  await send("PATCH", `/admin/packs/${id}`, { published: true });
  expect(await (await router.request("/packs")).json()).toMatchObject({
    packs: [{ previewUrl: `/sounds/${second}/playback.mp3`, soundCount: 2 }],
  });
});
