import { describe, expect, test } from "bun:test";
import { FfmpegError } from "../../infra/ffmpeg";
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

describe("POST /rooms/{code}/rounds/{roundId}/take", () => {
  test("convertit la prise et renvoie son URL", async () => {
    const ctx = await imitating();
    const res = await upload(ctx);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ url: takePath(ctx, ctx.host.playerId) });
  });

  test.each([
    ["audio/webm;codecs=opus", "matroska"],
    ["audio/ogg", "ogg"],
    ["audio/mp4", "mov"],
  ])("impose le démuxeur selon %s, et la durée maximale", async (type, demuxer) => {
    const calls: unknown[][] = [];
    const ctx = await imitating({
      transcode: async (...args) => {
        calls.push(args.slice(1));
        return new ArrayBuffer(4);
      },
    });
    expect((await upload(ctx, { type })).status).toBe(201);
    expect(calls).toEqual([[limits.takeMaxDurationMs, demuxer]]);
  });

  test("refuse un second envoi du même joueur pour le round", async () => {
    const ctx = await imitating();
    expect((await upload(ctx)).status).toBe(201);
    const again = await upload(ctx);
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("TAKE_ALREADY_UPLOADED");
    expect((await upload(ctx, { token: ctx.guest.sessionToken })).status).toBe(201);
  });

  test("refuse deux envois simultanés du même joueur", async () => {
    const ctx = await imitating();
    const responses = await Promise.all([upload(ctx), upload(ctx)]);
    expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  test("refuse un token absent ou invalide", async () => {
    const ctx = await imitating();
    const res = await upload(ctx, { token: "nope" });
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe("INVALID_SESSION");
  });

  test("refuse le token d'une autre salle", async () => {
    const ctx = await imitating();
    const other = ctx.rooms.create("Carol");
    expect((await upload(ctx, { token: other.sessionToken })).status).toBe(401);
  });

  test("répond 404 pour une salle ou un round inconnus", async () => {
    const ctx = await imitating();
    const noRoom = await upload(ctx, { code: "00000" });
    expect(noRoom.status).toBe(404);
    expect(await errorCode(noRoom)).toBe("ROOM_NOT_FOUND");
    const noRound = await upload(ctx, { round: crypto.randomUUID() });
    expect(noRound.status).toBe(404);
    expect(await errorCode(noRound)).toBe("ROUND_NOT_FOUND");
  });

  test("refuse un envoi hors phase d'imitation", async () => {
    const ctx = await imitating();
    submitAll(ctx);
    expect(ctx.room.game.phase).toBe("reveal");
    const res = await upload(ctx);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("INVALID_PHASE");
  });

  test("refuse un format non pris en charge", async () => {
    const ctx = await imitating();
    const res = await upload(ctx, { type: "audio/wav" });
    expect(res.status).toBe(415);
    expect(await errorCode(res)).toBe("UNSUPPORTED_FORMAT");
  });

  test("refuse une prise de plus de 512 Kio, avec ou sans Content-Length", async () => {
    const ctx = await imitating();
    for (const body of [
      new Uint8Array(limits.takeAudioMaxBytes + 1),
      chunked(limits.takeAudioMaxBytes + 1),
    ]) {
      const res = await upload(ctx, { body });
      expect(res.status).toBe(413);
      expect(await errorCode(res)).toBe("TAKE_TOO_LARGE");
    }
    expect((await upload(ctx)).status).toBe(201);
  });

  test("contrôle la session avant de lire un corps envoyé en chunked", async () => {
    const ctx = await imitating();
    const res = await upload(ctx, { token: "nope", body: chunked(limits.takeAudioMaxBytes + 1) });
    expect(res.status).toBe(401);
  });

  test("répond 422 si l'audio est illisible, et libère la place pour un nouvel essai", async () => {
    let fail = true;
    const ctx = await imitating({
      transcode: async () => {
        if (fail) throw new FfmpegError("ffmpeg exited with 1");
        return new ArrayBuffer(4);
      },
    });
    const res = await upload(ctx);
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe("INVALID_AUDIO");
    fail = false;
    expect((await upload(ctx)).status).toBe(201);
  });

  test("répond 422 si la conversion ne produit rien", async () => {
    const ctx = await imitating({ transcode: async () => new ArrayBuffer(0) });
    const res = await upload(ctx);
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe("INVALID_AUDIO");
  });

  test("répond 503 au-delà du plafond de conversions simultanées, sans garder la réservation", async () => {
    const conversions: (() => void)[] = [];
    const ctx = await imitating({
      maxTranscodes: 1,
      transcode: () =>
        new Promise((resolve) => conversions.push(() => resolve(new ArrayBuffer(4)))),
    });
    const pending = upload(ctx);
    await waitFor(() => conversions.length === 1);
    const busy = await upload(ctx, { token: ctx.guest.sessionToken });
    expect(busy.status).toBe(503);
    expect(await errorCode(busy)).toBe("SERVER_BUSY");
    conversions.shift()?.();
    expect((await pending).status).toBe(201);
    const retry = upload(ctx, { token: ctx.guest.sessionToken });
    await waitFor(() => conversions.length === 1);
    conversions.shift()?.();
    expect((await retry).status).toBe(201);
  });

  test("répond 409 si le round se termine pendant la conversion", async () => {
    let finish: (() => void) | undefined;
    const ctx = await imitating({
      mode: quickReveal,
      transcode: () =>
        new Promise((resolve) => {
          finish = () => resolve(new ArrayBuffer(4));
        }),
    });
    const pending = upload(ctx);
    await waitFor(() => finish !== undefined);
    submitAll(ctx);
    await waitFor(() => ctx.room.game.phase === "results");
    finish?.();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("INVALID_PHASE");
  });
});
