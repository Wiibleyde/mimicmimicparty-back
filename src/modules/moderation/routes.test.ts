import { describe, expect, test } from "bun:test";
import { moderationSetup, NOW, postJson } from "./moderation-fixtures";

type Page = { items: { pseudo: string }[]; total: number };

describe("GET /admin/users", () => {
  test("cherche par pseudo, sans tenir compte de la casse, avec pagination", async () => {
    const { router, moderator } = await moderationSetup();
    const res = await router.request("/admin/users?query=JOU&pageSize=1", {
      headers: moderator.headers,
    });
    expect(res.status).toBe(200);
    const page = (await res.json()) as Page;
    expect(page).toMatchObject({ total: 1, page: 1, pageSize: 1 });
    expect(page.items.map((u) => u.pseudo)).toEqual(["Joueur"]);
  });

  test("refuse un joueur en 403", async () => {
    const { router, player } = await moderationSetup();
    expect((await router.request("/admin/users", { headers: player.headers })).status).toBe(403);
  });
});

describe("GET /admin/users/{id}", () => {
  test("renvoie la fiche, les signalements reçus et les sanctions", async () => {
    const { router, moderator, player } = await moderationSetup();
    await router.request(
      `/admin/users/${player.id}/sanctions`,
      postJson(moderator.headers, { type: "WARNING", reason: "Langage" }),
    );
    const res = await router.request(`/admin/users/${player.id}`, { headers: moderator.headers });
    expect(await res.json()).toMatchObject({
      pseudo: "Joueur",
      reportsReceived: 2,
      sanctions: [{ type: "WARNING", reason: "Langage", authorId: moderator.id, expiresAt: null }],
    });
  });

  test("répond 404 pour un id inconnu", async () => {
    const { router, moderator } = await moderationSetup();
    const res = await router.request(`/admin/users/${crypto.randomUUID()}`, {
      headers: moderator.headers,
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /admin/users/{id}/sanctions", () => {
  test("bannit temporairement, recopie l'état sur le compte, audite et notifie", async () => {
    const setup = await moderationSetup();
    const res = await setup.router.request(
      `/admin/users/${setup.player.id}/sanctions`,
      postJson(setup.moderator.headers, { type: "BAN", reason: "Triche", durationHours: 24 }),
    );
    expect(res.status).toBe(201);
    const until = new Date(NOW.getTime() + 24 * 3_600_000);
    expect(await res.json()).toMatchObject({ type: "BAN", expiresAt: until.toISOString() });
    expect(await setup.repository.findUser(setup.player.id)).toMatchObject({
      bannedAt: NOW,
      bannedUntil: until,
    });
    expect(setup.sanctioned).toHaveLength(1);
    expect(setup.auditEntries[0]).toMatchObject({
      actorId: setup.moderator.id,
      action: "sanction.create",
      targetId: setup.player.id,
    });
  });

  test("rend muet jusqu'à l'échéance", async () => {
    const setup = await moderationSetup();
    await setup.router.request(
      `/admin/users/${setup.player.id}/sanctions`,
      postJson(setup.admin.headers, { type: "MUTE", reason: "Cris", durationHours: 1 }),
    );
    expect(await setup.moderation.isMuted(setup.player.id)).toBe(true);
  });

  test.each([
    [{ type: "MUTE", reason: "Cris" }, "un mute sans durée"],
    [{ type: "WARNING", reason: "x", durationHours: 2 }, "un avertissement avec durée"],
    [{ type: "BAN", reason: "" }, "un motif vide"],
  ])("refuse %p en 400 (%s)", async (body) => {
    const { router, moderator, player } = await moderationSetup();
    const res = await router.request(
      `/admin/users/${player.id}/sanctions`,
      postJson(moderator.headers, body),
    );
    expect(res.status).toBe(400);
  });

  test("interdit de sanctionner un rôle égal ou supérieur, ou soi-même", async () => {
    const { router, moderator, admin } = await moderationSetup();
    const ban = { type: "BAN", reason: "Abus" };
    const onAdmin = await router.request(
      `/admin/users/${admin.id}/sanctions`,
      postJson(moderator.headers, ban),
    );
    expect(await onAdmin.json()).toMatchObject({ error: { code: "INSUFFICIENT_RANK" } });
    const onSelf = await router.request(
      `/admin/users/${admin.id}/sanctions`,
      postJson(admin.headers, ban),
    );
    expect(await onSelf.json()).toMatchObject({ error: { code: "CANNOT_SANCTION_SELF" } });
  });

  test("répond 404 pour un compte inconnu", async () => {
    const { router, admin } = await moderationSetup();
    const res = await router.request(
      `/admin/users/${crypto.randomUUID()}/sanctions`,
      postJson(admin.headers, { type: "WARNING", reason: "x" }),
    );
    expect(res.status).toBe(404);
  });
});

describe("DELETE /admin/users/{id}/restrictions", () => {
  test("lève ban et mute, garde l'historique, et audite", async () => {
    const setup = await moderationSetup();
    const url = `/admin/users/${setup.player.id}`;
    await setup.router.request(
      `${url}/sanctions`,
      postJson(setup.admin.headers, { type: "BAN", reason: "x" }),
    );
    const res = await setup.router.request(`${url}/restrictions`, {
      method: "DELETE",
      headers: setup.admin.headers,
    });
    expect(res.status).toBe(204);
    expect(await setup.repository.findUser(setup.player.id)).toMatchObject({ bannedAt: null });
    expect(await setup.repository.listSanctions(setup.player.id)).toHaveLength(1);
    expect(setup.auditEntries[0]?.action).toBe("sanction.lift");
  });

  test("refuse de lever ses propres restrictions ou celles d'un rôle égal", async () => {
    const { router, moderator, admin, repository, moderation } = await moderationSetup();
    await router.request(
      `/admin/users/${moderator.id}/sanctions`,
      postJson(admin.headers, { type: "MUTE", reason: "x", durationHours: 1 }),
    );
    const lift = (headers: Record<string, string>) =>
      router.request(`/admin/users/${moderator.id}/restrictions`, { method: "DELETE", headers });
    expect(await (await lift(moderator.headers)).json()).toMatchObject({
      error: { code: "CANNOT_SANCTION_SELF" },
    });
    const otherModerator = { userId: crypto.randomUUID(), role: "MODERATOR" as const };
    expect(await moderation.liftRestrictions(otherModerator, moderator.id)).toEqual({
      ok: false,
      code: "INSUFFICIENT_RANK",
    });
    expect(await repository.findUser(moderator.id)).not.toMatchObject({ mutedUntil: null });
  });

  test("répond 404 pour un compte inconnu", async () => {
    const { router, admin } = await moderationSetup();
    const res = await router.request(`/admin/users/${crypto.randomUUID()}/restrictions`, {
      method: "DELETE",
      headers: admin.headers,
    });
    expect(res.status).toBe(404);
  });
});
