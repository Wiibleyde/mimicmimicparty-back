import { describe, expect, spyOn, test } from "bun:test";
import { app } from "../../http/app";
import { limits } from "../../lib/limits";
import { waitFor } from "../../testing/wait-for";
import {
  chunked,
  errorCode,
  imitating,
  quickReveal,
  submitAll,
  takePath,
  upload,
} from "./routes-fixtures";
import { takeService } from "./service";

describe("GET /rooms/{code}/rounds/{roundId}/takes/{playerId}.mp3", () => {
  test("ne sert rien pendant l'imitation", async () => {
    const ctx = await imitating();
    await upload(ctx);
    const res = await ctx.router.request(takePath(ctx, ctx.host.playerId));
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("TAKE_NOT_FOUND");
  });

  test("sert en reveal la prise révélée ou déjà révélée, pas les suivantes", async () => {
    const ctx = await imitating();
    await upload(ctx);
    await upload(ctx, { token: ctx.guest.sessionToken });
    submitAll(ctx);
    const [first, second] = ctx.room.game.round?.revealOrder ?? [];
    if (!first || !second) throw new Error("revealOrder vide");
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBe(takePath(ctx, first));
    expect((await ctx.router.request(takePath(ctx, second))).status).toBe(404);

    const mp3 = await ctx.router.request(takePath(ctx, first));
    expect(mp3.status).toBe(200);
    expect(mp3.headers.get("content-type")).toBe("audio/mpeg");
    expect(mp3.headers.get("cache-control")).toBe("no-store");
    expect(mp3.headers.get("content-length")).toBe("4");
    expect(new Uint8Array(await mp3.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    const partial = await ctx.router.request(takePath(ctx, first), {
      headers: { Range: "bytes=1-2" },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 1-2/4");

    ctx.rooms.next(ctx.room.code, ctx.host.playerId);
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(200);
    expect((await ctx.router.request(takePath(ctx, second))).status).toBe(200);

    ctx.rooms.revealPlayer(ctx.room.code, ctx.host.playerId, first);
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBe(takePath(ctx, first));
    expect((await ctx.router.request(takePath(ctx, second))).status).toBe(200);
  });

  test("après un retour en arrière, la prise suivant le dernier joueur révélé reste cachée", async () => {
    const ctx = await imitating({ guestNames: ["Bob", "Carol"] });
    for (const { sessionToken } of [ctx.host, ...ctx.guests]) {
      await upload(ctx, { token: sessionToken });
    }
    submitAll(ctx);
    const [first = "", second = "", third = ""] = ctx.room.game.round?.revealOrder ?? [];
    ctx.rooms.next(ctx.room.code, ctx.host.playerId);
    ctx.rooms.revealPlayer(ctx.room.code, ctx.host.playerId, first);
    expect(ctx.room.game.round).toMatchObject({ revealIndex: 0, maxRevealIndex: 1 });
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(200);
    expect((await ctx.router.request(takePath(ctx, second))).status).toBe(200);
    const hidden = await ctx.router.request(takePath(ctx, third));
    expect(hidden.status).toBe(404);
    expect(await errorCode(hidden)).toBe("TAKE_NOT_FOUND");
  });

  test("revealedTakeUrl vaut null pour un joueur révélé sans audio", async () => {
    const ctx = await imitating();
    submitAll(ctx);
    expect(ctx.room.game.phase).toBe("reveal");
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBeNull();
  });

  test("répond 400 si le fichier n'est pas <uuid>.mp3", async () => {
    const ctx = await imitating();
    const res = await ctx.router.request(
      `/rooms/${ctx.room.code}/rounds/${ctx.roundId}/takes/${ctx.guest.playerId}.wav`,
    );
    expect(res.status).toBe(400);
  });
});

describe("nettoyage des prises", () => {
  test("vide les prises à la fin du round", async () => {
    const ctx = await imitating({ mode: quickReveal });
    await upload(ctx);
    await upload(ctx, { token: ctx.guest.sessionToken });
    submitAll(ctx);
    expect(ctx.room.game.phase).toBe("reveal");
    expect(ctx.service.revealedTakeUrl(ctx.room)).not.toBeNull();
    await waitFor(() => ctx.room.game.phase === "results");
    const round = ctx.room.game.round;
    if (round)
      ctx.room.game = { ...ctx.room.game, phase: "reveal", round: { ...round, revealIndex: 0 } };
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBeNull();
  });

  test("vide les prises à la fermeture de la salle", async () => {
    const ctx = await imitating();
    await upload(ctx);
    await upload(ctx, { token: ctx.guest.sessionToken });
    submitAll(ctx);
    const [first, second] = ctx.room.game.round?.revealOrder ?? [];
    ctx.rooms.leave(ctx.room.code, second ?? "");
    expect(ctx.room.game.phase).toBe("reveal");
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBe(takePath(ctx, first ?? ""));
    ctx.rooms.leave(ctx.room.code, first ?? "");
    expect(ctx.rooms.get(ctx.room.code)).toBeUndefined();
    expect(ctx.service.revealedTakeUrl(ctx.room)).toBeNull();
  });
});

describe("app", () => {
  test("refuse en 413 une prise trop grosse envoyée en chunked sur l'app montée", async () => {
    const check = spyOn(takeService, "check").mockReturnValue({ ok: true, playerId: "x" });
    try {
      const res = await app.request(`/rooms/12345/rounds/${crypto.randomUUID()}/take`, {
        method: "POST",
        headers: { Authorization: "Bearer token", "Content-Type": "audio/webm" },
        body: chunked(limits.takeAudioMaxBytes + 1),
      });
      expect(res.status).toBe(413);
      expect(await errorCode(res)).toBe("TAKE_TOO_LARGE");
    } finally {
      check.mockRestore();
    }
  });

  test("échappe à la limite globale de 16 Kio", async () => {
    const res = await app.request(`/rooms/12345/rounds/${crypto.randomUUID()}/take`, {
      method: "POST",
      headers: { Authorization: "Bearer nope", "Content-Type": "audio/webm" },
      body: new Uint8Array(64 * 1024),
    });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("ROOM_NOT_FOUND");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  test("sert les prises avec Cross-Origin-Resource-Policy cross-origin", async () => {
    const res = await app.request(
      `/rooms/12345/rounds/${crypto.randomUUID()}/takes/${crypto.randomUUID()}.mp3`,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });
});
