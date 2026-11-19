import { describe, expect, spyOn, test } from "bun:test";
import type { GameMode } from "../../game/core/machine";
import { createRoomManager } from "../../game/runtime/room-manager";
import type { SoundFeatures } from "../../game/scoring/features";
import { app } from "../../http/app";
import { AudioError, ffmpegAudio, transcodeTake, withTempFile } from "../../infra/audio";
import { limits } from "../../lib/limits";
import { createTakeRoutes } from "./routes";
import { createTakeService, type Transcode, takeService } from "./service";

const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;

const slowReveal: GameMode = {
  id: "test",
  rounds: 1,
  uniqueSounds: false,
  durations: {
    listeningMs: 5,
    imitatingMs: 60_000,
    submitGraceMs: 0,
    revealPaddingMs: 60_000,
    resultsMs: 60_000,
  },
};
const quickReveal: GameMode = {
  ...slowReveal,
  durations: { ...slowReveal.durations, revealPaddingMs: 5 },
};

async function waitFor(condition: () => boolean, timeoutMs = 2_000) {
  const until = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > until) throw new Error("condition not met in time");
    await Bun.sleep(2);
  }
}

const takeFeatures: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1,
  pitch: [],
  onsets: [],
};

const fakeMp3: Transcode = async () => new Uint8Array([1, 2, 3, 4]).buffer;

type Options = { transcode?: Transcode; mode?: GameMode; maxTranscodes?: number };

async function imitating({ transcode = fakeMp3, mode = slowReveal, maxTranscodes }: Options = {}) {
  const rooms = createRoomManager(
    { activeSoundIds: async () => ["sound-a"], referenceFeatures: async () => new Map() },
    { mode, loadingTimeoutMs: 5, startDelayMs: 0, random: () => 0 },
  );
  const service = createTakeService({ rooms, transcode, maxTranscodes });
  const router = createTakeRoutes(service);
  const host = rooms.create("Alice");
  const guest = rooms.join(host.room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);
  const { room } = host;
  rooms.setLobbyReady(room.code, guest.playerId, true);
  await rooms.start(room.code, host.playerId);
  const roundId = room.game.round?.id ?? "";
  rooms.ready(room.code, host.playerId, roundId);
  rooms.ready(room.code, guest.playerId, roundId);
  await waitFor(() => room.game.phase === "imitating");
  return { rooms, service, router, room, host, guest, roundId };
}

type Ctx = Awaited<ReturnType<typeof imitating>>;

type UploadOptions = {
  body?: Uint8Array | ArrayBuffer | ReadableStream;
  type?: string;
  token?: string;
  code?: string;
  round?: string;
};

function upload(
  { router, room, roundId, host }: Ctx,
  {
    body = new Uint8Array([1, 2, 3]),
    type = "audio/webm;codecs=opus",
    token = host.sessionToken,
    code = room.code,
    round = roundId,
  }: UploadOptions = {},
  target: { request: typeof router.request } = router,
) {
  return target.request(`/rooms/${code}/rounds/${round}/take`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": type },
    body,
  });
}

function submitAll({ rooms, room, roundId, host, guest }: Ctx) {
  for (const { playerId } of [host, guest])
    rooms.submit(room.code, playerId, roundId, takeFeatures);
}

const takePath = ({ room, roundId }: Ctx, playerId: string) =>
  `/rooms/${room.code}/rounds/${roundId}/takes/${playerId}.mp3`;

async function errorCode(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

function chunked(bytes: number) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
}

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
        if (fail) throw new AudioError("ffmpeg exited with 1");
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

    const round = ctx.room.game.round;
    if (round) ctx.room.game = { ...ctx.room.game, round: { ...round, revealIndex: 1 } };
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(200);
    expect((await ctx.router.request(takePath(ctx, second))).status).toBe(200);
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

describe.skipIf(!hasFfmpeg)("conversion réelle", () => {
  test("convertit un enregistrement webm/opus en MP3 mono", async () => {
    const webm = await withTempFile(new Blob([]), async (path) => {
      const output = `${path}.webm`;
      Bun.spawnSync([
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "libopus",
        output,
      ]);
      return Bun.file(output).arrayBuffer();
    });
    const ctx = await imitating({ transcode: transcodeTake });
    expect((await upload(ctx, { body: webm })).status).toBe(201);
    expect((await upload(ctx, { body: webm, token: ctx.guest.sessionToken })).status).toBe(201);
    submitAll(ctx);
    const url = ctx.service.revealedTakeUrl(ctx.room);
    expect(url).toBe(takePath(ctx, ctx.room.game.round?.revealOrder[0] ?? ""));
    const mp3 = await (await ctx.router.request(url ?? "")).arrayBuffer();
    const probe = await withTempFile(new Blob([mp3]), (path) => ffmpegAudio.probe(path));
    expect(probe?.format).toBe("mp3");
    expect(Math.abs((probe?.durationMs ?? 0) - 1000)).toBeLessThan(150);
  });

  test("refuse en 422 un fichier qui ne correspond pas au Content-Type", async () => {
    const ctx = await imitating({ transcode: transcodeTake });
    const res = await upload(ctx, {
      type: "audio/ogg",
      body: new TextEncoder().encode("pas un son"),
    });
    expect(res.status).toBe(422);
  });
});
