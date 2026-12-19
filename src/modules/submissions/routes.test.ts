import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { adminSetup } from "../admin/admin-fixtures";
import { postJson } from "../moderation/moderation-fixtures";
import type { NewSoundInput } from "../sounds/types";
import { createSubmissionEvents } from "./events";
import { createMemorySubmissionRepository } from "./memory-repository";
import { createSubmissionRoutes } from "./routes";
import { createSubmissionService } from "./service";
import type { SubmissionReviewed } from "./types";

const AUTHOR = "00000000-0000-4000-8000-0000000000a1";
const SOUND_ID = "00000000-0000-4000-8000-0000000000b1";

async function setup({ nameTaken = false } = {}) {
  const admin = await adminSetup();
  const files = createMemoryStorage();
  await files.upload("submissions/chat.wav", new Uint8Array([1, 2, 3]).buffer, "audio/mpeg");
  const repository = createMemorySubmissionRepository();
  const submission = repository.save({
    authorId: AUTHOR,
    name: "Chat",
    fileKey: "submissions/chat.wav",
  });
  const added: NewSoundInput[] = [];
  const reviewed: SubmissionReviewed[] = [];
  const events = createSubmissionEvents();
  events.onReviewed((review) => reviewed.push(review));
  const service = createSubmissionService({
    repository,
    files,
    audit: admin.audit,
    events,
    sounds: {
      add: async (input) => {
        if (nameTaken) return { ok: false, code: "NAME_TAKEN" };
        added.push(input);
        return { ok: true, sound: { id: SOUND_ID } as never };
      },
    },
  });
  const router = createSubmissionRoutes({ submissions: service, auth: admin.auth });
  return { ...admin, router, submission, added, reviewed, repository, files };
}

describe("file des propositions", () => {
  test("liste les propositions en attente avec l'URL d'écoute, et sert le fichier", async () => {
    const { router, moderator, submission } = await setup();
    const res = await router.request("/admin/submissions?status=PENDING", {
      headers: moderator.headers,
    });
    const audioUrl = `/admin/submissions/${submission.id}/audio`;
    expect(await res.json()).toMatchObject({ total: 1, items: [{ name: "Chat", audioUrl }] });
    const audio = await router.request(audioUrl, { headers: moderator.headers });
    expect(audio.headers.get("content-type")).toBe("audio/wav");
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  test("refuse un joueur en 403", async () => {
    const { router, player } = await setup();
    expect((await router.request("/admin/submissions", { headers: player.headers })).status).toBe(
      403,
    );
  });
});

describe("POST /admin/submissions/{id}/accept", () => {
  test("ajoute le son, accepte la proposition, notifie l'auteur et audite", async () => {
    const ctx = await setup();
    const { router, moderator, submission } = ctx;
    const url = `/admin/submissions/${submission.id}/accept`;
    const res = await router.request(
      url,
      postJson(moderator.headers, { name: "Miaou", aliases: ["chat"] }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: "ACCEPTED",
      soundId: SOUND_ID,
      reviewerId: moderator.id,
    });
    expect(ctx.added).toMatchObject([{ name: "Miaou", aliases: ["chat"], category: null }]);
    expect(ctx.reviewed).toEqual([
      { id: submission.id, authorId: AUTHOR, name: "Chat", status: "ACCEPTED", comment: null },
    ]);
    expect(ctx.auditEntries[0]?.action).toBe("submission.accept");
    expect(await ctx.files.exists("submissions/chat.wav")).toBe(false);
    const again = await router.request(url, postJson(moderator.headers, {}));
    expect(again.status).toBe(409);
  });

  test("relaie l'erreur d'ajout du son sans changer la proposition", async () => {
    const { router, moderator, submission } = await setup({ nameTaken: true });
    const res = await router.request(
      `/admin/submissions/${submission.id}/accept`,
      postJson(moderator.headers, {}),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "NAME_TAKEN" } });
    const list = await router.request("/admin/submissions?status=PENDING", {
      headers: moderator.headers,
    });
    expect(await list.json()).toMatchObject({ total: 1, items: [{ reviewerId: null }] });
  });

  test("reprend une acceptation interrompue, mais pas une acceptation en cours", async () => {
    const ctx = await setup();
    const url = `/admin/submissions/${ctx.submission.id}/accept`;
    const claim = { status: "ACCEPTED", soundId: null, reviewerId: ctx.admin.id } as const;
    await ctx.repository.update(ctx.submission.id, { ...claim, reviewedAt: new Date() });
    expect((await ctx.router.request(url, postJson(ctx.moderator.headers, {}))).status).toBe(409);
    await ctx.repository.update(ctx.submission.id, { ...claim, reviewedAt: new Date(0) });
    const res = await ctx.router.request(url, postJson(ctx.moderator.headers, {}));
    expect(await res.json()).toMatchObject({ status: "ACCEPTED", soundId: SOUND_ID });
  });

  test("n'ajoute qu'un son pour deux acceptations simultanées", async () => {
    const ctx = await setup();
    const url = `/admin/submissions/${ctx.submission.id}/accept`;
    const accept = () => ctx.router.request(url, postJson(ctx.moderator.headers, {}));
    const statuses = await Promise.all([accept(), accept()]);
    expect(statuses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(ctx.added).toHaveLength(1);
  });

  test("répond 404 pour une proposition inconnue", async () => {
    const { router, moderator } = await setup();
    const res = await router.request(
      `/admin/submissions/${crypto.randomUUID()}/accept`,
      postJson(moderator.headers, {}),
    );
    expect(res.status).toBe(404);
  });
});

describe("POST /admin/submissions/{id}/decline", () => {
  test.each(["REJECTED", "NEEDS_CHANGES"] as const)(
    "passe la proposition en %s avec son motif",
    async (status) => {
      const { router, moderator, submission, reviewed } = await setup();
      const res = await router.request(
        `/admin/submissions/${submission.id}/decline`,
        postJson(moderator.headers, { status, comment: "Trop bruité" }),
      );
      expect(await res.json()).toMatchObject({ status, reviewComment: "Trop bruité" });
      expect(reviewed[0]).toMatchObject({ status, comment: "Trop bruité" });
    },
  );

  test("exige un motif", async () => {
    const { router, moderator, submission } = await setup();
    const res = await router.request(
      `/admin/submissions/${submission.id}/decline`,
      postJson(moderator.headers, { status: "REJECTED" }),
    );
    expect(res.status).toBe(400);
  });
});
