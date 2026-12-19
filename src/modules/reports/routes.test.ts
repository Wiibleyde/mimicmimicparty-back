import { describe, expect, test } from "bun:test";
import { reference, testRoomManager } from "../../game/runtime/room-manager-fixtures";
import { createMemoryStorage } from "../../infra/storage";
import { moderationSetup, postJson } from "../moderation/moderation-fixtures";
import { createMemoryReportRepository } from "./memory-repository";
import { createReportRoutes } from "./routes";
import { createReportService } from "./service";

const ROUND = "00000000-0000-4000-8000-0000000000c1";
const SOUND = "00000000-0000-4000-8000-0000000000d1";
const DECOY = "00000000-0000-4000-8000-0000000000d2";

async function setup({ soundUpdateFails = false, ownedSound = false } = {}) {
  const moderation = await moderationSetup();
  const rooms = testRoomManager();
  const host = rooms.create("Alice", undefined, {
    account: { userId: moderation.player.id, avatarUrl: null },
  });
  const guest = rooms.join(host.room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);
  host.room.references = new Map([[SOUND, reference]]);
  host.room.soundNames = new Map([
    [SOUND, "Vrai"],
    [DECOY, "Leurre"],
  ]);
  const files = createMemoryStorage();
  const deactivated: string[] = [];
  const repository = createMemoryReportRepository();
  const newIds: string[] = [];
  const service = createReportService({
    repository,
    rooms,
    files,
    newId: () => {
      newIds.push(crypto.randomUUID());
      return newIds.at(-1) as string;
    },
    audit: moderation.audit,
    moderation: moderation.moderation,
    takes: {
      recording: (code, roundId, playerId) =>
        code === host.room.code && roundId === ROUND && playerId === host.playerId
          ? new Uint8Array([7, 7]).buffer
          : undefined,
    },
    sounds: {
      update: async (id) => {
        if (soundUpdateFails) return { ok: false, code: "SOUND_NOT_FOUND" };
        deactivated.push(id);
        return { ok: true, sound: {} as never };
      },
      ownerId: async () => (ownedSound ? moderation.player.id : null),
    },
  });
  const router = createReportRoutes({ reports: service, auth: moderation.auth });
  const report = (body: unknown, token = guest.sessionToken) =>
    router.request(
      `/rooms/${host.room.code}/reports`,
      postJson({ Authorization: `Bearer ${token}` }, body),
    );
  const resolve = (id: string, body: unknown, headers = moderation.moderator.headers) =>
    router.request(`/admin/reports/${id}/resolve`, postJson(headers, body));
  return {
    ...moderation,
    rooms,
    host,
    guest,
    router,
    report,
    resolve,
    files,
    deactivated,
    repository,
    newIds,
  };
}

const created = async (res: Response) => ((await res.json()) as { id: string }).id;

describe("POST /rooms/{code}/reports", () => {
  test("signale l'imitation d'un joueur et conserve sa prise", async () => {
    const ctx = await setup();
    const res = await ctx.report({
      target: { type: "PLAYER", playerId: ctx.host.playerId, roundId: ROUND },
      reason: "OFFENSIVE_AUDIO",
    });
    expect(res.status).toBe(201);
    const list = await ctx.router.request("/admin/reports", { headers: ctx.moderator.headers });
    const id = await created(res);
    expect(await list.json()).toMatchObject({
      items: [
        {
          id,
          reporterNickname: "Bob",
          reportedNickname: "Alice",
          reportedUserId: ctx.player.id,
          audioUrl: `/admin/reports/${id}/audio`,
        },
      ],
    });
    const audio = await ctx.router.request(`/admin/reports/${id}/audio`, {
      headers: ctx.moderator.headers,
    });
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(new Uint8Array([7, 7]));
  });

  test.each([
    [{ type: "PLAYER", playerId: crypto.randomUUID() }, 404, "PLAYER_NOT_FOUND"],
    [{ type: "SOUND", soundId: crypto.randomUUID() }, 404, "SOUND_NOT_IN_ROOM"],
  ])("refuse la cible %p", async (target, status, code) => {
    const res = await (await setup()).report({ target, reason: "OTHER" });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });

  test("refuse un second signalement ouvert sur la même cible", async () => {
    const ctx = await setup();
    const body = { target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" };
    expect((await ctx.report(body)).status).toBe(201);
    const again = await ctx.report(body);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "ALREADY_REPORTED" } });
    expect((await ctx.report(body, ctx.host.sessionToken)).status).toBe(201);
  });

  test("accepte un leurre de Son mystère comme le bon son", async () => {
    const ctx = await setup();
    const right = await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" });
    const decoy = await ctx.report({ target: { type: "SOUND", soundId: DECOY }, reason: "OTHER" });
    expect(decoy.status).toBe(right.status);
    expect(Object.keys((await decoy.json()) as object)).toEqual(["id"]);
  });

  test("ignore un faux roundId : l'anti-doublon tient", async () => {
    const ctx = await setup();
    const target = (roundId: string) => ({
      target: { type: "PLAYER", playerId: ctx.host.playerId, roundId },
      reason: "OTHER",
    });
    const first = await ctx.report(target(crypto.randomUUID()));
    expect(first.status).toBe(201);
    expect(await ctx.repository.findById(await created(first))).toMatchObject({ roundId: null });
    expect((await ctx.report(target(crypto.randomUUID()))).status).toBe(409);
  });

  test("signale la caméra sans rien conserver, en plus d'un signalement du joueur", async () => {
    const ctx = await setup();
    const { playerId } = ctx.host;
    const camera = { type: "PLAYER", playerId, roundId: ROUND, camera: true };
    const first = await ctx.report({ target: camera, reason: "OTHER" });
    expect(first.status).toBe(201);
    const id = await created(first);
    expect(await ctx.repository.findById(id)).toMatchObject({
      reportedNickname: "Alice",
      camera: true,
      roundId: null,
      audioKey: null,
    });
    expect(await ctx.files.exists(`reports/${id}.mp3`)).toBe(false);
    expect((await ctx.report({ target: camera, reason: "OTHER" })).status).toBe(409);
    const name = { type: "PLAYER", playerId };
    expect((await ctx.report({ target: name, reason: "OFFENSIVE_NAME" })).status).toBe(201);
    expect((await ctx.resolve(id, { action: "DISMISS" })).status).toBe(200);
  });

  test("supprime l'extrait vocal si le signalement n'est pas enregistré", async () => {
    const ctx = await setup();
    ctx.repository.create = async () => {
      throw new Error("base indisponible");
    };
    const res = await ctx.report({
      target: { type: "PLAYER", playerId: ctx.host.playerId, roundId: ROUND },
      reason: "OTHER",
    });
    expect(res.status).toBe(500);
    expect(await ctx.files.exists(`reports/${ctx.newIds[0]}.mp3`)).toBe(false);
  });

  test("refuse de se signaler soi-même ou sans session", async () => {
    const ctx = await setup();
    const self = await ctx.report({
      target: { type: "PLAYER", playerId: ctx.guest.playerId },
      reason: "OTHER",
    });
    expect(self.status).toBe(400);
    const anonymous = await ctx.report(
      { target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" },
      "faux",
    );
    expect(anonymous.status).toBe(401);
  });
});

describe("POST /admin/reports/{id}/resolve", () => {
  test("classe sans suite, puis refuse un second traitement", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" }),
    );
    const res = await ctx.resolve(id, { action: "DISMISS" });
    expect(await res.json()).toMatchObject({ status: "DISMISSED", handledById: ctx.moderator.id });
    expect((await ctx.resolve(id, { action: "DISMISS" })).status).toBe(409);
    expect(ctx.auditEntries[0]).toMatchObject({ action: "report.resolve", targetId: id });
  });

  test("traite une seule fois deux résolutions simultanées", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId },
        reason: "CHEATING",
      }),
    );
    const sanction = { action: "SANCTION", sanction: { type: "WARNING", reason: "Triche" } };
    const statuses = await Promise.all([ctx.resolve(id, sanction), ctx.resolve(id, sanction)]);
    expect(statuses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(ctx.sanctioned).toHaveLength(1);
  });

  test("reprend un traitement interrompu, mais pas un traitement en cours", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" }),
    );
    const claim = { status: "RESOLVED", handledById: ctx.admin.id, resolution: null } as const;
    await ctx.repository.update(id, { ...claim, handledAt: new Date() });
    expect((await ctx.resolve(id, { action: "DISMISS" })).status).toBe(409);
    await ctx.repository.update(id, { ...claim, handledAt: new Date(0) });
    expect(await (await ctx.resolve(id, { action: "DISMISS" })).json()).toMatchObject({
      status: "DISMISSED",
      resolution: "DISMISS",
    });
  });

  test("rouvre le signalement si l'action échoue", async () => {
    const ctx = await setup({ soundUpdateFails: true });
    const id = await created(
      await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" }),
    );
    expect((await ctx.resolve(id, { action: "DELETE_CONTENT" })).status).toBe(422);
    expect((await ctx.resolve(id, { action: "DISMISS" })).status).toBe(200);
  });

  test("supprime l'imitation conservée même en classant sans suite", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId, roundId: ROUND },
        reason: "OTHER",
      }),
    );
    expect(await ctx.files.exists(`reports/${id}.mp3`)).toBe(true);
    expect(await (await ctx.resolve(id, { action: "DISMISS" })).json()).toMatchObject({
      audioUrl: null,
    });
    expect(await ctx.files.exists(`reports/${id}.mp3`)).toBe(false);
  });

  test("garde la résolution et l'extrait si la suppression du fichier échoue", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId, roundId: ROUND },
        reason: "CHEATING",
      }),
    );
    ctx.files.delete = async () => {
      throw new Error("Garage indisponible");
    };
    const sanction = { action: "SANCTION", sanction: { type: "WARNING", reason: "Triche" } };
    expect((await ctx.resolve(id, sanction)).status).toBe(200);
    expect(await ctx.repository.findById(id)).toMatchObject({
      resolution: expect.stringMatching(/^SANCTION:/),
      audioKey: `reports/${id}.mp3`,
    });
    expect((await ctx.resolve(id, sanction)).status).toBe(409);
    expect(ctx.sanctioned).toHaveLength(1);
  });

  test("supprime l'imitation conservée", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId, roundId: ROUND },
        reason: "OFFENSIVE_AUDIO",
      }),
    );
    const res = await ctx.resolve(id, { action: "DELETE_CONTENT" });
    expect(await res.json()).toMatchObject({ status: "RESOLVED", audioUrl: null });
    expect(await ctx.files.exists(`reports/${id}.mp3`)).toBe(false);
  });

  test("désactive un son signalé", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OTHER" }),
    );
    await ctx.resolve(id, { action: "DELETE_CONTENT" });
    expect(ctx.deactivated).toEqual([SOUND]);
  });

  test("répond 422 sans contenu à supprimer", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId },
        reason: "OFFENSIVE_NAME",
      }),
    );
    expect(await (await ctx.resolve(id, { action: "DELETE_CONTENT" })).json()).toMatchObject({
      error: { code: "NOTHING_TO_DELETE" },
    });
  });

  test("sanctionne le compte signalé", async () => {
    const ctx = await setup();
    const id = await created(
      await ctx.report({
        target: { type: "PLAYER", playerId: ctx.host.playerId },
        reason: "CHEATING",
      }),
    );
    const res = await ctx.resolve(id, {
      action: "SANCTION",
      sanction: { type: "WARNING", reason: "Triche" },
    });
    expect(await res.json()).toMatchObject({ status: "RESOLVED" });
    expect(ctx.sanctioned).toMatchObject([{ userId: ctx.player.id, type: "WARNING" }]);
  });

  test("sanctionne l'auteur d'un son personnel signalé", async () => {
    const ctx = await setup({ ownedSound: true });
    const id = await created(
      await ctx.report({ target: { type: "SOUND", soundId: SOUND }, reason: "OFFENSIVE_AUDIO" }),
    );
    expect(await ctx.repository.findById(id)).toMatchObject({ reportedUserId: ctx.player.id });
    const res = await ctx.resolve(id, {
      action: "SANCTION",
      sanction: { type: "WARNING", reason: "Son offensant" },
    });
    expect(res.status).toBe(200);
    expect(ctx.sanctioned).toMatchObject([{ userId: ctx.player.id, type: "WARNING" }]);
  });

  test("refuse de sanctionner un invité", async () => {
    const ctx = await setup();
    const reporterRes = await ctx.report(
      { target: { type: "PLAYER", playerId: ctx.guest.playerId }, reason: "OTHER" },
      ctx.host.sessionToken,
    );
    const res = await ctx.resolve(await created(reporterRes), {
      action: "SANCTION",
      sanction: { type: "WARNING", reason: "x" },
    });
    expect(await res.json()).toMatchObject({ error: { code: "TARGET_NOT_SANCTIONABLE" } });
  });

  test("répond 404 pour un signalement inconnu, et 403 à un joueur", async () => {
    const ctx = await setup();
    expect((await ctx.resolve(crypto.randomUUID(), { action: "DISMISS" })).status).toBe(404);
    expect(
      (await ctx.resolve(crypto.randomUUID(), { action: "DISMISS" }, ctx.player.headers)).status,
    ).toBe(403);
  });
});
