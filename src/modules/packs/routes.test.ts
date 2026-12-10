import { describe, expect, test } from "bun:test";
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
  const packs = createPackService({
    repository: createMemoryPackRepository(sounds),
    audit: admin.audit,
  });
  const router = createPackRoutes({ packs, auth: admin.auth });
  const send = (method: string, url: string, body: unknown) =>
    router.request(url, { ...postJson(admin.admin.headers, body), method });
  const create = async (name = "Animaux") => {
    const res = await send("POST", "/admin/packs", { name });
    return ((await res.json()) as { id: string }).id;
  };
  return { ...admin, router, send, create, sounds };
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
    packs: [{ id: published, name: "Animaux", accessType: "FREE", soundCount: 1 }],
  });
});
