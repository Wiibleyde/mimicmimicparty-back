import { describe, expect, test } from "bun:test";
import { reference, testRoomManager } from "../../game/runtime/room-manager-fixtures";
import { createMemoryStorage } from "../../infra/storage";
import { moderationSetup, postJson } from "../moderation/moderation-fixtures";
import { createMemoryReportRepository } from "./memory-repository";
import { createReportRoutes } from "./routes";
import { createReportService } from "./service";

const ROUND = "00000000-0000-4000-8000-0000000000c1";
const SOUND = "00000000-0000-4000-8000-0000000000d1";

async function setup() {
  const moderation = await moderationSetup();
  const rooms = testRoomManager();
  const host = rooms.create("Alice", undefined, {
    account: { userId: moderation.player.id, avatarUrl: null },
  });
  const guest = rooms.join(host.room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);
  host.room.references = new Map([[SOUND, reference]]);
  const files = createMemoryStorage();
  const deactivated: string[] = [];
  const service = createReportService({
    repository: createMemoryReportRepository(),
    rooms,
    files,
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
        deactivated.push(id);
        return { ok: true, sound: {} as never };
      },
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
  return { ...moderation, rooms, host, guest, router, report, resolve, files, deactivated };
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
