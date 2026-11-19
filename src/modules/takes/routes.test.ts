import { describe, expect, test } from "bun:test";
import { createRoomManager } from "../../game/runtime/room-manager";
import { app } from "../../http/app";
import { AudioError, ffmpegAudio, transcodeTake, withTempFile } from "../../infra/audio";
import { limits } from "../../lib/limits";
import { createTakeRoutes } from "./routes";
import { createTakeService } from "./service";

const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;

const quickMode = {
  id: "test",
  rounds: 1,
  uniqueSounds: false,
  durations: { listeningMs: 5, imitatingMs: 60_000, resultsMs: 60_000 },
};

async function waitFor(condition: () => boolean, timeoutMs = 2_000) {
  const until = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > until) throw new Error("condition not met in time");
    await Bun.sleep(2);
  }
}

type Transcode = Parameters<typeof createTakeService>[0]["transcode"];

const fakeMp3 = async () => new Uint8Array([1, 2, 3, 4]).buffer;

function setup(transcode: Transcode = fakeMp3) {
  const rooms = createRoomManager(
    { activeSoundIds: async () => ["sound-a"] },
    { mode: quickMode, loadingTimeoutMs: 5, startDelayMs: 0, random: () => 0 },
  );
  const service = createTakeService({ rooms, transcode });
  const router = createTakeRoutes(service);
  const host = rooms.create("Alice");
  const guest = rooms.join(host.room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);
  return { rooms, service, router, room: host.room, host, guest };
}

async function imitating(transcode?: Transcode) {
  const ctx = setup(transcode);
  const { rooms, room, host, guest } = ctx;
  rooms.setLobbyReady(room.code, guest.playerId, true);
  await rooms.start(room.code, host.playerId);
  const roundId = room.game.round?.id ?? "";
  rooms.ready(room.code, host.playerId, roundId);
  rooms.ready(room.code, guest.playerId, roundId);
  await waitFor(() => room.game.phase === "imitating");
  return { ...ctx, roundId };
}

type Ctx = Awaited<ReturnType<typeof imitating>>;

function upload(
  { router, room, roundId, host }: Ctx,
  {
    body = new Uint8Array([1, 2, 3]) as Uint8Array | ArrayBuffer,
    type = "audio/webm;codecs=opus",
    token = host.sessionToken,
    code = room.code,
    round = roundId,
  }: {
    body?: Uint8Array | ArrayBuffer;
    type?: string;
    token?: string;
    code?: string;
    round?: string;
  } = {},
) {
  return router.request(`/rooms/${code}/rounds/${round}/take`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": type },
    body,
  });
}

async function errorCode(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe("POST /rooms/{code}/rounds/{roundId}/take", () => {
  test("convertit la prise et renvoie son URL, servie en MP3 sans cache", async () => {
    const ctx = await imitating();
    const res = await upload(ctx);
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    expect(url).toBe(
      `/rooms/${ctx.room.code}/rounds/${ctx.roundId}/takes/${ctx.host.playerId}.mp3`,
    );
    expect(ctx.service.has(ctx.room.code, ctx.roundId, ctx.host.playerId)).toBe(true);

    const mp3 = await ctx.router.request(url);
    expect(mp3.status).toBe(200);
    expect(mp3.headers.get("content-type")).toBe("audio/mpeg");
    expect(mp3.headers.get("cache-control")).toBe("no-store");
    expect(mp3.headers.get("content-length")).toBe("4");
    expect(new Uint8Array(await mp3.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));

    const partial = await ctx.router.request(url, { headers: { Range: "bytes=1-2" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 1-2/4");
  });

  test("passe la durée maximale à la conversion", async () => {
    let maxDurationMs = 0;
    const ctx = await imitating(async (_, max) => {
      maxDurationMs = max;
      return fakeMp3();
    });
    expect((await upload(ctx)).status).toBe(201);
    expect(maxDurationMs).toBe(limits.takeMaxDurationMs);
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
    const statuses = await Promise.all([upload(ctx), upload(ctx)]).then((all) =>
      all.map((res) => res.status).sort(),
    );
    expect(statuses).toEqual([201, 409]);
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
    const ctx = setup();
    const { rooms, room, host, guest } = ctx;
    rooms.setLobbyReady(room.code, guest.playerId, true);
    await rooms.start(room.code, host.playerId);
    const roundId = room.game.round?.id ?? "";
    expect(room.game.phase).toBe("loading");
    const res = await upload({ ...ctx, roundId });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("INVALID_PHASE");
  });

  test("refuse un format non pris en charge", async () => {
    const ctx = await imitating();
    const res = await upload(ctx, { type: "audio/wav" });
    expect(res.status).toBe(415);
    expect(await errorCode(res)).toBe("UNSUPPORTED_FORMAT");
  });

  test("refuse une prise de plus de 512 Kio", async () => {
    const ctx = await imitating();
    const res = await upload(ctx, { body: new Uint8Array(limits.takeAudioMaxBytes + 1) });
    expect(res.status).toBe(413);
    expect(await errorCode(res)).toBe("TAKE_TOO_LARGE");
  });

  test("répond 422 si l'audio est illisible, et libère la place pour un nouvel essai", async () => {
    let fail = true;
    const ctx = await imitating(async () => {
      if (fail) throw new AudioError("ffmpeg exited with 1");
      return fakeMp3();
    });
    const res = await upload(ctx);
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe("INVALID_AUDIO");
    fail = false;
    expect((await upload(ctx)).status).toBe(201);
  });

  test("répond 409 si le round se termine pendant la conversion", async () => {
    let finish: (() => void) | undefined;
    const ctx = await imitating(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(new ArrayBuffer(4));
        }),
    );
    const pending = upload(ctx);
    await waitFor(() => finish !== undefined);
    ctx.rooms.submit(ctx.room.code, ctx.host.playerId, ctx.roundId);
    ctx.rooms.submit(ctx.room.code, ctx.guest.playerId, ctx.roundId);
    expect(ctx.room.game.phase).toBe("results");
    finish?.();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("INVALID_PHASE");
  });
});

describe("GET /rooms/{code}/rounds/{roundId}/takes/{playerId}.mp3", () => {
  test("répond 404 sans prise", async () => {
    const ctx = await imitating();
    const res = await ctx.router.request(
      `/rooms/${ctx.room.code}/rounds/${ctx.roundId}/takes/${ctx.guest.playerId}.mp3`,
    );
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("TAKE_NOT_FOUND");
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
    const ctx = await imitating();
    await upload(ctx);
    ctx.rooms.submit(ctx.room.code, ctx.host.playerId, ctx.roundId);
    ctx.rooms.submit(ctx.room.code, ctx.guest.playerId, ctx.roundId);
    expect(ctx.room.game.phase).toBe("results");
    expect(ctx.service.has(ctx.room.code, ctx.roundId, ctx.host.playerId)).toBe(false);
  });

  test("vide les prises à la fermeture de la salle", async () => {
    const ctx = await imitating();
    await upload(ctx);
    ctx.rooms.leave(ctx.room.code, ctx.guest.playerId);
    expect(ctx.service.has(ctx.room.code, ctx.roundId, ctx.host.playerId)).toBe(true);
    ctx.rooms.leave(ctx.room.code, ctx.host.playerId);
    expect(ctx.rooms.get(ctx.room.code)).toBeUndefined();
    expect(ctx.service.has(ctx.room.code, ctx.roundId, ctx.host.playerId)).toBe(false);
  });
});

describe("app", () => {
  test("monte la route d'envoi avec sa propre limite de taille", async () => {
    const res = await app.request(`/rooms/00000/rounds/${crypto.randomUUID()}/take`, {
      method: "POST",
      headers: { Authorization: "Bearer nope", "Content-Type": "audio/webm" },
      body: new Uint8Array(64 * 1024),
    });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("ROOM_NOT_FOUND");
  });

  test("sert les prises avec Cross-Origin-Resource-Policy cross-origin", async () => {
    const res = await app.request(
      `/rooms/00000/rounds/${crypto.randomUUID()}/takes/${crypto.randomUUID()}.mp3`,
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
    const ctx = await imitating(transcodeTake);
    const res = await upload(ctx, { body: webm });
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    const mp3 = await (await ctx.router.request(url)).arrayBuffer();
    const probe = await withTempFile(new Blob([mp3]), (path) => ffmpegAudio.probe(path));
    expect(probe?.format).toBe("mp3");
    expect(Math.abs((probe?.durationMs ?? 0) - 1000)).toBeLessThan(150);
  });
});
