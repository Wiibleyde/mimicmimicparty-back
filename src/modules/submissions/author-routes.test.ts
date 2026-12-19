import { describe, expect, test } from "bun:test";
import type { AudioProcessor } from "../../infra/audio";
import { FfmpegError } from "../../infra/ffmpeg";
import { limits } from "../../lib/limits";
import { postJson } from "../moderation/moderation-fixtures";
import { fakeAudio } from "../sounds/service-fixtures";
import { authorSetup } from "./author-fixtures";
import type { SubmitError } from "./types";

describe("POST /submissions", () => {
  test("enregistre la proposition en attente, avec le fichier tel quel et l'extension de son format réel", async () => {
    const ctx = await authorSetup(
      fakeAudio({
        probe: async () => ({ format: "flac", durationMs: 1000 }),
        transcodeForPlayback: async () => {
          throw new FfmpegError("pas de transcodage à l'envoi");
        },
      }),
    );
    const res = await ctx.submit({
      file: new File(["fLaC"], "chat.mp3", { type: "audio/mpeg" }),
      category: "animaux",
      source: " https://youtu.be/chat ",
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string };
    expect(body).toMatchObject({
      name: "Chat",
      category: "animaux",
      source: "https://youtu.be/chat",
      status: "PENDING",
      reviewComment: null,
      soundId: null,
    });
    expect(body).not.toHaveProperty("reviewerId");
    expect(body).not.toHaveProperty("authorId");
    const stored = await ctx.files.read(`submissions/${body.id}/original.flac`);
    expect(await stored?.slice(0, stored.size).text()).toBe("fLaC");

    const queue = await ctx.adminRouter.request("/admin/submissions?status=PENDING", {
      headers: ctx.moderator.headers,
    });
    expect(await queue.json()).toMatchObject({
      total: 1,
      items: [{ id: body.id, authorId: ctx.player.id }],
    });
  });

  test("enregistre une catégorie et une source vides comme absentes", async () => {
    const res = await (await authorSetup()).submit({ category: " ", source: "" });
    expect(await res.json()).toMatchObject({ category: null, source: null });
  });

  test("exige une session", async () => {
    const ctx = await authorSetup();
    const res = await ctx.submit({}, {});
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
  });

  test("refuse un compte rendu muet sans rien stocker", async () => {
    const ctx = await authorSetup();
    ctx.mutedIds.add(ctx.player.id);
    const res = await ctx.submit();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "ACCOUNT_MUTED" } });
    expect((await ctx.repository.list(undefined, { page: 1, pageSize: 10 })).total).toBe(0);
  });

  test.each([
    ["sans fichier", { file: "" }],
    ["sans nom", { name: " " }],
    ["avec un lien hors YouTube et SoundCloud", { source: "https://example.test/chat" }],
    ["avec un lien en http", { source: "http://youtube.com/watch?v=abc" }],
    ["avec un sous-domaine trompeur", { source: "https://youtube.com.exemple.fr/x" }],
    ["avec une source trop longue", { source: "a".repeat(limits.submissionSourceMaxLength + 1) }],
  ])("refuse un envoi %s", async (_, fields) => {
    const res = await (await authorSetup()).submit(fields);
    expect(res.status).toBe(400);
  });

  test("refuse un corps de plus de 5 Mio avec un 413", async () => {
    const file = new Blob([new Uint8Array(limits.soundMaxBytes + 128 * 1024)]);
    const res = await (await authorSetup()).submit({ file });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "FILE_TOO_LARGE" } });
  });

  test.each<[string, Partial<AudioProcessor>, number, SubmitError]>([
    [
      "un format hors liste",
      { probe: async () => ({ format: "mov,mp4", durationMs: 900 }) },
      415,
      "UNSUPPORTED_FORMAT",
    ],
    ["un fichier qui n'est pas de l'audio", { probe: async () => null }, 422, "INVALID_AUDIO"],
    [
      "un son de plus de 15 s",
      { probe: async () => ({ format: "mp3", durationMs: 15_001 }) },
      422,
      "SOUND_TOO_LONG",
    ],
    ["un son muet", { decodeToPcm: async () => new Float32Array(16_000) }, 422, "SILENT_SOUND"],
  ])("refuse %s sans rien stocker", async (_, overrides, status, code) => {
    const ctx = await authorSetup(fakeAudio(overrides));
    const res = await ctx.submit({ file: new File(["RIFF"], "faux.wav", { type: "audio/wav" }) });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
    expect((await ctx.repository.list(undefined, { page: 1, pageSize: 10 })).total).toBe(0);
  });

  test("refuse au-delà de 10 propositions en attente, sans compter celles déjà traitées", async () => {
    const ctx = await authorSetup();
    const pending = { authorId: ctx.player.id, name: "Son", fileKey: "k" };
    for (let i = 0; i < limits.pendingSubmissionsMax - 1; i++) {
      ctx.repository.save({ ...pending, fileKey: `submissions/${i}.wav` });
    }
    ctx.repository.save({ ...pending, fileKey: "submissions/old.wav", status: "NEEDS_CHANGES" });
    expect((await ctx.submit()).status).toBe(201);
    const res = await ctx.submit();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "TOO_MANY_PENDING" } });
  });

  test("limite le débit par compte, même depuis plusieurs IP", async () => {
    const ctx = await authorSetup();
    for (let i = 0; i < limits.submissionRate.max; i++) {
      expect((await ctx.submit({ name: " " }, ctx.player.headers, `10.0.2.${i}`)).status).toBe(400);
    }
    const res = await ctx.submit({}, ctx.player.headers, "10.0.3.1");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect((await ctx.submit({}, ctx.moderator.headers, "10.0.3.1")).status).toBe(201);
  });
});

describe("GET /me/submissions", () => {
  test("liste les propositions de l'auteur, de la plus récente à la plus ancienne", async () => {
    const ctx = await authorSetup();
    await ctx.submit({ name: "Chat" });
    await ctx.submit({ name: "Chien" });
    await ctx.submit({ name: "Autre" }, ctx.moderator.headers);
    const res = await ctx.router.request("/me/submissions?pageSize=1", {
      headers: ctx.player.headers,
    });
    const body = (await res.json()) as { items: object[] };
    expect(body).toMatchObject({ total: 2, page: 1, pageSize: 1, items: [{ name: "Chien" }] });
    expect(body.items[0]).not.toHaveProperty("reviewerId");
  });

  test("montre le statut et le motif d'une proposition traitée", async () => {
    const ctx = await authorSetup();
    ctx.repository.save({
      authorId: ctx.player.id,
      name: "Chat",
      fileKey: "submissions/chat.wav",
      status: "NEEDS_CHANGES",
      reviewerId: ctx.moderator.id,
      reviewedAt: new Date("2026-12-01T10:00:00Z"),
      reviewComment: "Coupe le blanc du début",
    });
    const res = await ctx.router.request("/me/submissions", { headers: ctx.player.headers });
    expect(await res.json()).toMatchObject({
      items: [
        {
          status: "NEEDS_CHANGES",
          reviewComment: "Coupe le blanc du début",
          reviewedAt: "2026-12-01T10:00:00.000Z",
        },
      ],
    });
  });

  test("exige une session", async () => {
    const ctx = await authorSetup();
    expect((await ctx.router.request("/me/submissions")).status).toBe(401);
  });
});

describe("POST /submissions : doublons", () => {
  const bytes = () => new Blob(["RIFF"]);

  test("refuse en 409 le fichier d'un son de la bibliothèque, sans l'analyser", async () => {
    let probes = 0;
    const ctx = await authorSetup(
      fakeAudio({
        probe: async () => {
          probes++;
          return { format: "wav", durationMs: 1000 };
        },
      }),
    );
    await ctx.sounds.add({ file: bytes(), name: "Chat", aliases: [], category: null });
    const res = await ctx.submit({ file: bytes() });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "DUPLICATE_SOUND" } });
    expect(probes).toBe(1);
  });

  test("refuse le fichier d'une proposition en attente, même d'un autre auteur", async () => {
    const ctx = await authorSetup();
    expect((await ctx.submit({ file: bytes() })).status).toBe(201);
    const res = await ctx.submit({ file: bytes(), name: "Autre" }, ctx.moderator.headers);
    expect(await res.json()).toMatchObject({ error: { code: "DUPLICATE_SOUND" } });
  });

  test.each(["REJECTED", "NEEDS_CHANGES"] as const)(
    "accepte de nouveau un fichier dont la proposition est passée en %s",
    async (status) => {
      const ctx = await authorSetup();
      const { id } = (await (await ctx.submit({ file: bytes() })).json()) as { id: string };
      await ctx.adminRouter.request(
        `/admin/submissions/${id}/decline`,
        postJson(ctx.moderator.headers, { status, comment: "Trop bruité" }),
      );
      expect((await ctx.submit({ file: bytes() })).status).toBe(201);
    },
  );

  test("refuse le fichier d'une proposition acceptée", async () => {
    const ctx = await authorSetup();
    const { id } = (await (await ctx.submit({ file: bytes() })).json()) as { id: string };
    const accepted = await ctx.adminRouter.request(
      `/admin/submissions/${id}/accept`,
      postJson(ctx.moderator.headers, {}),
    );
    expect(await accepted.json()).toMatchObject({ status: "ACCEPTED" });
    expect((await ctx.submit({ file: bytes() })).status).toBe(409);
  });
});
