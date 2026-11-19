import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { type GameEvent, type GameState, transition } from "../game/core/machine";
import { type Player, roomManager } from "../game/runtime/room-manager";
import type { SoundFeatures } from "../game/scoring/features";
import { scoreTake } from "../game/scoring/take";
import { app } from "../http/app";
import { errorReporter } from "../infra/sentry";
import { limits } from "../lib/limits";
import { soundService } from "../modules/sounds/service";
import { takeService } from "../modules/takes/service";
import { POLICY_VIOLATION, websocketHandler } from "./handler";
import { parseClientMessage, type ServerMessage } from "./protocol";

const features: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1000,
  pitch: [60, null],
  onsets: [0],
};

describe("parseClientMessage", () => {
  test("parse un rejoin et refuse un rejoin incomplet", () => {
    expect(
      parseClientMessage('{"type":"rejoin","payload":{"code":"12345","sessionToken":"abc"}}'),
    ).toEqual({
      ok: true,
      message: { type: "rejoin", payload: { code: "12345", sessionToken: "abc" } },
    });
    expect(parseClientMessage('{"type":"rejoin","payload":{"code":"12345"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("accepte un ping valide", () => {
    expect(parseClientMessage('{"type":"ping","payload":{"ts":1}}')).toEqual({
      ok: true,
      message: { type: "ping", payload: { ts: 1 } },
    });
  });

  test("accepte un start_game sans payload", () => {
    expect(parseClientMessage('{"type":"start_game"}')).toEqual({
      ok: true,
      message: { type: "start_game" },
    });
  });

  test("accepte un play_again sans payload", () => {
    expect(parseClientMessage('{"type":"play_again"}')).toEqual({
      ok: true,
      message: { type: "play_again" },
    });
  });

  test("parse le nombre de rounds de start_game et refuse hors bornes", () => {
    expect(parseClientMessage('{"type":"start_game","payload":{}}')).toEqual({
      ok: true,
      message: { type: "start_game" },
    });
    for (const rounds of [1, limits.maxRounds]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "start_game", payload: { rounds } })),
      ).toEqual({ ok: true, message: { type: "start_game", payload: { rounds } } });
    }
    for (const payload of [{ rounds: 0 }, { rounds: limits.maxRounds + 1 }, { rounds: 2.5 }, 3]) {
      expect(parseClientMessage(JSON.stringify({ type: "start_game", payload }))).toMatchObject({
        ok: false,
        code: "INVALID_MESSAGE",
      });
    }
  });

  test("rejette un JSON invalide", () => {
    expect(parseClientMessage("not json")).toMatchObject({ ok: false, code: "INVALID_JSON" });
  });

  test("rejette un type inconnu", () => {
    expect(parseClientMessage('{"type":"nope"}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un playback_started sans playedAt numérique", () => {
    expect(
      parseClientMessage('{"type":"playback_started","payload":{"roundId":"r","playedAt":"1"}}'),
    ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
  });

  test("rejette un lobby_ready sans booléen", () => {
    expect(parseClientMessage('{"type":"lobby_ready","payload":{"ready":"yes"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un imitation_submitted sans roundId", () => {
    expect(parseClientMessage('{"type":"imitation_submitted","payload":{}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("parse un imitation_submitted avec ses features", () => {
    expect(
      parseClientMessage(
        JSON.stringify({ type: "imitation_submitted", payload: { roundId: "r", features } }),
      ),
    ).toEqual({
      ok: true,
      message: { type: "imitation_submitted", payload: { roundId: "r", features } },
    });
  });

  test("rejette un payload invalide", () => {
    expect(parseClientMessage('{"type":"echo","payload":{"text":42}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });
});

describe("serveur WebSocket", () => {
  let server: ReturnType<typeof Bun.serve>;
  let ws: WebSocket;
  let next: () => Promise<ServerMessage>;
  let playerId: string;
  let token: string;
  let catalog: ReturnType<typeof spyOn<typeof soundService, "activeSoundIds">>;
  let references: ReturnType<typeof spyOn<typeof soundService, "referenceFeatures">>;

  async function openClient(token: string) {
    const client = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    const messages: ServerMessage[] = [];
    const pending: ((message: ServerMessage) => void)[] = [];
    client.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage;
      const resolve = pending.shift();
      if (resolve) resolve(message);
      else messages.push(message);
    };
    await new Promise((resolve) => client.addEventListener("open", resolve, { once: true }));
    const nextMessage = (): Promise<ServerMessage> => {
      const message = messages.shift();
      if (message) return Promise.resolve(message);
      return new Promise((resolve) => pending.push(resolve));
    };
    return { ws: client, next: nextMessage };
  }

  async function openClientInRoom(token: string) {
    const client = await openClient(token);
    await client.next();
    await client.next();
    return client;
  }

  beforeAll(async () => {
    catalog = spyOn(soundService, "activeSoundIds");
    catalog.mockResolvedValue(["sound-a", "sound-b", "sound-c"]);
    references = spyOn(soundService, "referenceFeatures");
    references.mockImplementation(async (ids) => new Map(ids.map((id) => [id, features])));
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
    ({ playerId, token } = roomManager.create("Alice"));
    ({ ws, next } = await openClient(token));
  });

  afterAll(() => {
    catalog.mockRestore();
    references.mockRestore();
    ws.close();
    server.stop(true);
  });

  test("envoie un welcome puis la liste des joueurs à la connexion", async () => {
    expect(await next()).toEqual({ type: "welcome", payload: { clientId: playerId } });
    expect(await next()).toEqual({
      type: "players_updated",
      payload: {
        hostId: playerId,
        players: [
          { id: playerId, nickname: "Alice", color: "chart-1", lobbyReady: false, connected: true },
        ],
      },
    });
  });

  test("répond pong à un ping avec l'heure du serveur", async () => {
    const before = Date.now();
    ws.send(JSON.stringify({ type: "ping", payload: { ts: 123 } }));
    const pong = await next();
    const after = Date.now();
    if (pong.type !== "pong") throw new Error(pong.type);
    expect(pong.payload.ts).toBe(123);
    expect(pong.payload.serverTs).toBeGreaterThanOrEqual(before);
    expect(pong.payload.serverTs).toBeLessThanOrEqual(after);
  });

  test("accepte un message binaire", async () => {
    ws.send(new TextEncoder().encode(JSON.stringify({ type: "ping", payload: { ts: 7 } })));
    expect(await next()).toMatchObject({ type: "pong", payload: { ts: 7 } });
  });

  test("renvoie un echo", async () => {
    ws.send(JSON.stringify({ type: "echo", payload: { text: "salut" } }));
    expect(await next()).toEqual({ type: "echo", payload: { text: "salut" } });
  });

  test("renvoie une erreur sur message invalide", async () => {
    ws.send("oops");
    expect(await next()).toMatchObject({ type: "error", payload: { code: "INVALID_JSON" } });
  });

  test("refuse une connexion sans token valide ou avec un token déjà utilisé", async () => {
    for (const query of ["", "?token=nope", `?token=${token}`]) {
      const res = await fetch(`http://localhost:${server.port}/ws${query}`);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "INVALID_TOKEN" } });
    }
  });

  test("refuse une requête HTTP classique et libère la place", async () => {
    const { room, token } = roomManager.create("Bob");
    const res = await fetch(`http://localhost:${server.port}/ws?token=${token}`);
    expect(res.status).toBe(426);
    expect(await res.json()).toMatchObject({ error: { code: "UPGRADE_REQUIRED" } });
    expect(roomManager.join(room.code, "Carol")).toMatchObject({
      ok: false,
      code: "ROOM_NOT_FOUND",
    });
  });

  test("diffuse la liste des joueurs à chaque arrivée et départ", async () => {
    const host = roomManager.create("Frank", "chart-2");
    const frank = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Grace", "chart-2");
    if (!guest.ok) throw new Error(guest.code);
    const frankPlayer: Player = {
      id: host.playerId,
      nickname: "Frank",
      color: "chart-2",
      lobbyReady: false,
      connected: true,
    };
    const gracePlayer: Player = {
      id: guest.playerId,
      nickname: "Grace",
      color: "chart-2",
      lobbyReady: false,
      connected: true,
    };
    expect(await frank.next()).toEqual({
      type: "players_updated",
      payload: { hostId: host.playerId, players: [frankPlayer, gracePlayer] },
    });

    const grace = await openClientInRoom(guest.token);
    frank.ws.close();
    expect(await grace.next()).toEqual({
      type: "players_updated",
      payload: {
        hostId: host.playerId,
        players: [{ ...frankPlayer, connected: false }, gracePlayer],
      },
    });
    expect(await grace.next()).toEqual({
      type: "player_disconnected",
      payload: { playerId: host.playerId },
    });
    roomManager.leave(host.room.code, host.playerId);
    expect(await grace.next()).toEqual({
      type: "players_updated",
      payload: { hostId: guest.playerId, players: [gracePlayer] },
    });
    grace.ws.close();
  });

  test("lance la partie pour tous les joueurs quand l'hôte le demande", async () => {
    const host = roomManager.create("Heidi");
    const heidi = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Ivan");
    if (!guest.ok) throw new Error(guest.code);
    await heidi.next();
    const ivan = await openClientInRoom(guest.token);

    ivan.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await ivan.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toMatchObject({
      type: "error",
      payload: { code: "PLAYERS_NOT_READY" },
    });

    ivan.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    const ivanReady = await heidi.next();
    expect(ivanReady).toMatchObject({
      type: "players_updated",
      payload: { players: [{ lobbyReady: false }, { id: guest.playerId, lobbyReady: true }] },
    });
    expect(await ivan.next()).toEqual(ivanReady);

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toEqual({ type: "game_started" });
    expect(await ivan.next()).toEqual({ type: "game_started" });
    const loading = await heidi.next();
    if (loading.type !== "phase_changed") throw new Error(loading.type);
    const soundId = loading.payload.round?.soundId;
    expect(loading).toEqual({
      type: "phase_changed",
      payload: {
        phase: "loading",
        round: {
          id: expect.any(String),
          index: 0,
          total: 3,
          soundId: expect.stringMatching(/^sound-[abc]$/),
          soundUrl: `/sounds/${soundId}/playback.mp3`,
          startAt: null,
          skippedIds: [],
          revealOrder: [],
          revealedPlayerId: null,
          takeUrl: null,
          revealedScore: null,
          scores: {},
        },
        deadline: expect.any(Number),
      },
    });
    expect(await ivan.next()).toEqual(loading);
    const progress = await heidi.next();
    if (progress.type !== "ready_progress") throw new Error(progress.type);
    const { roundId } = progress.payload;
    expect(progress.payload).toEqual({ roundId, ready: 0, total: 2 });
    expect(await ivan.next()).toEqual(progress);

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toMatchObject({
      type: "error",
      payload: { code: "GAME_ALREADY_STARTED" },
    });
    heidi.ws.close();
    ivan.ws.close();
  });

  test("démarre le round quand tous les joueurs sont prêts", async () => {
    const host = roomManager.create("Judy");
    const judy = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Karl");
    if (!guest.ok) throw new Error(guest.code);
    await judy.next();
    const karl = await openClientInRoom(guest.token);
    karl.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await judy.next();
    await karl.next();

    judy.ws.send(JSON.stringify({ type: "start_game" }));
    for (const client of [judy, karl]) {
      await client.next();
      await client.next();
    }
    const progress = await judy.next();
    await karl.next();
    if (progress.type !== "ready_progress") throw new Error(progress.type);
    const { roundId } = progress.payload;

    karl.ws.send(
      JSON.stringify({
        type: "imitation_submitted",
        payload: { roundId, features: { ...features, onsets: [500, 100] } },
      }),
    );
    expect(await karl.next()).toEqual({
      type: "error",
      payload: {
        code: "INVALID_MESSAGE",
        message: "`imitation_submitted` has invalid features.onsets.1: must be strictly increasing",
      },
    });

    karl.ws.send(JSON.stringify({ type: "imitation_submitted", payload: { roundId, features } }));
    expect(await karl.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_PHASE" },
    });

    karl.ws.send(JSON.stringify({ type: "ready", payload: { roundId: "nope" } }));
    expect(await karl.next()).toMatchObject({
      type: "error",
      payload: { code: "ROUND_NOT_FOUND" },
    });

    karl.ws.send(JSON.stringify({ type: "ready", payload: { roundId } }));
    const halfReady = { type: "ready_progress", payload: { roundId, ready: 1, total: 2 } } as const;
    expect(await judy.next()).toEqual(halfReady);
    expect(await karl.next()).toEqual(halfReady);

    judy.ws.send(JSON.stringify({ type: "ready", payload: { roundId } }));
    const listening = await judy.next();
    expect(listening).toMatchObject({
      type: "phase_changed",
      payload: { phase: "listening", round: { id: roundId, startAt: expect.any(Number) } },
    });
    expect(await karl.next()).toEqual(listening);
    const roundStarted = await judy.next();
    expect(roundStarted).toEqual({
      type: "round_started",
      payload: { roundId, startAt: expect.any(Number) },
    });
    expect(await karl.next()).toEqual(roundStarted);
    if (roundStarted.type !== "round_started") throw new Error(roundStarted.type);
    const { startAt } = roundStarted.payload;

    karl.ws.send(
      JSON.stringify({ type: "playback_started", payload: { roundId, playedAt: startAt + 5 } }),
    );
    const report: ServerMessage = {
      type: "playback_report",
      payload: {
        roundId,
        startAt,
        players: [{ playerId: guest.playerId, deltaMs: 5 }],
        spreadMs: 0,
      },
    };
    expect(await judy.next()).toEqual(report);
    expect(await karl.next()).toEqual(report);
    judy.ws.close();
    karl.ws.close();
  });

  test("relance une partie terminée dans la même salle quand l'hôte rejoue", async () => {
    const host = roomManager.create("Nina");
    const nina = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Oscar");
    if (!guest.ok) throw new Error(guest.code);
    await nina.next();
    const oscar = await openClientInRoom(guest.token);
    oscar.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await nina.next();
    await oscar.next();

    nina.ws.send(JSON.stringify({ type: "play_again" }));
    expect(await nina.next()).toMatchObject({ type: "error", payload: { code: "INVALID_PHASE" } });

    nina.ws.send(JSON.stringify({ type: "start_game" }));
    for (const client of [nina, oscar]) for (let i = 0; i < 3; i++) await client.next();
    const room = roomManager.get(host.room.code);
    if (!room) throw new Error("room not found");
    clearTimeout(room.phaseTimer);
    room.game = { ...room.game, phase: "finished" };

    oscar.ws.send(JSON.stringify({ type: "play_again" }));
    expect(await oscar.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    nina.ws.send(JSON.stringify({ type: "play_again" }));
    const lobby = {
      type: "phase_changed",
      payload: { phase: "lobby", round: null, deadline: null },
    };
    const players = {
      type: "players_updated",
      payload: {
        hostId: host.playerId,
        players: [
          { id: host.playerId, lobbyReady: false },
          { id: guest.playerId, lobbyReady: false },
        ],
      },
    };
    for (const client of [nina, oscar]) {
      expect(await client.next()).toEqual(lobby as ServerMessage);
      expect(await client.next()).toMatchObject(players);
    }

    oscar.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await nina.next();
    await oscar.next();
    nina.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await nina.next()).toEqual({ type: "game_started" });
    expect(await nina.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "loading", round: { index: 0 } },
    });
    nina.ws.close();
    oscar.ws.close();
  });

  async function closeCodeAfter(send: (client: WebSocket) => void) {
    const { ws: client } = await openClient(roomManager.create("Mallory").token);
    const closed = new Promise<number>((resolve) =>
      client.addEventListener("close", (event) => resolve(event.code), { once: true }),
    );
    send(client);
    return closed;
  }

  test("ferme la connexion d'un client qui dépasse son quota de messages", async () => {
    const code = await closeCodeAfter((client) => {
      for (let i = 0; i <= limits.wsMessages.max; i++) {
        client.send(JSON.stringify({ type: "ping", payload: { ts: i } }));
      }
    });
    expect(code).toBe(POLICY_VIOLATION);
  });

  test("ferme la connexion sur un message trop volumineux", async () => {
    const code = await closeCodeAfter((client) => {
      client.send("x".repeat(limits.wsPayloadMaxBytes + 1));
    });
    expect([1006, 1009]).toContain(code);
  });

  test("remonte à Sentry une erreur de traitement sans fermer la connexion", async () => {
    const host = roomManager.create("Oscar");
    const oscar = await openClientInRoom(host.token);
    const capture = spyOn(errorReporter, "capture");
    const start = spyOn(roomManager, "start").mockImplementationOnce(() => {
      throw new Error("kaboom");
    });

    oscar.ws.send(JSON.stringify({ type: "start_game" }));
    oscar.ws.send(JSON.stringify({ type: "ping", payload: { ts: 1 } }));
    expect(await oscar.next()).toEqual({
      type: "error",
      payload: { code: "INTERNAL_ERROR", message: "Erreur interne" },
    });
    expect(await oscar.next()).toMatchObject({ type: "pong", payload: { ts: 1 } });
    expect(capture).toHaveBeenCalledWith(expect.any(Error), {
      clientId: host.playerId,
      roomCode: host.room.code,
      messageType: "start_game",
    });

    capture.mockRestore();
    start.mockRestore();
    oscar.ws.close();
  });

  test("refuse le lancement avec une erreur claire si le catalogue est trop petit", async () => {
    const host = roomManager.create("Rupert");
    const rupert = await openClientInRoom(host.token);
    catalog.mockResolvedValueOnce(["sound-a"]);

    rupert.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await rupert.next()).toEqual({
      type: "error",
      payload: {
        code: "NOT_ENOUGH_SOUNDS",
        message: "Pas assez de sons actifs dans le catalogue : 1 pour 3 nécessaires",
      },
    });
    rupert.ws.close();
  });

  test("remonte à Sentry l'échec de la lecture du catalogue au lancement", async () => {
    const host = roomManager.create("Peggy");
    const peggy = await openClientInRoom(host.token);
    const capture = spyOn(errorReporter, "capture");
    catalog.mockRejectedValueOnce(new Error("database down"));

    peggy.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await peggy.next()).toEqual({
      type: "error",
      payload: { code: "INTERNAL_ERROR", message: "Erreur interne" },
    });
    expect(capture).toHaveBeenCalledWith(expect.any(Error), {
      clientId: host.playerId,
      roomCode: host.room.code,
      messageType: "start_game",
    });
    expect(roomManager.get(host.room.code)?.game.phase).toBe("lobby");

    capture.mockRestore();
    peggy.ws.close();
  });

  test("marque le joueur déconnecté sans le retirer de sa salle", async () => {
    const { room, token, playerId: daveId } = roomManager.create("Dave");
    const host = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    await new Promise((resolve) => host.addEventListener("open", resolve, { once: true }));
    host.close();
    await new Promise((resolve) => host.addEventListener("close", resolve, { once: true }));
    await Bun.sleep(10);
    expect(room.players).toMatchObject([{ id: daveId, connected: false }]);
    roomManager.leave(room.code, daveId);
  });

  test("restaure l'état et prévient les autres joueurs quand un joueur se reconnecte", async () => {
    const host = roomManager.create("Trent");
    const guest = roomManager.join(host.room.code, "Uma");
    if (!guest.ok) throw new Error(guest.code);
    const trent = await openClientInRoom(host.token);
    const uma = await openClientInRoom(guest.token);
    uma.ws.close();
    expect(await trent.next()).toMatchObject({ type: "players_updated" });
    expect(await trent.next()).toEqual({
      type: "player_disconnected",
      payload: { playerId: guest.playerId },
    });

    const back = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
    const messages: ServerMessage[] = [];
    back.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data))));
    await new Promise((resolve) => back.addEventListener("open", resolve, { once: true }));
    back.send(
      JSON.stringify({
        type: "rejoin",
        payload: { code: host.room.code, sessionToken: guest.sessionToken },
      }),
    );
    expect(await trent.next()).toMatchObject({ type: "players_updated" });
    expect(await trent.next()).toEqual({
      type: "player_reconnected",
      payload: { playerId: guest.playerId },
    });
    await Bun.sleep(10);
    expect(messages[0]).toEqual({ type: "welcome", payload: { clientId: guest.playerId } });
    expect(messages.map((m) => m.type)).toContain("players_updated");
    expect(host.room.players.every((p) => p.connected)).toBe(true);
    back.close();
    trent.ws.close();
  });

  const score = (total: number) => ({ total, pitch: total, rhythm: null });

  function play(game: GameState, steps: (GameEvent | "tick")[]): GameState {
    const ctx = {
      now: Date.now(),
      newId: () => crypto.randomUUID(),
      loadingTimeoutMs: 60_000,
      startDelayMs: 0,
      random: () => 0,
    };
    const tick = (state: GameState): GameEvent => ({
      type: "timeout",
      phase: state.phase,
      stepId: state.round?.stepId ?? "",
    });
    return steps.reduce(
      (state, step) => transition(state, step === "tick" ? tick(state) : step, ctx).state,
      game,
    );
  }

  const imitatingSteps = (ids: string[]): (GameEvent | "tick")[] => [
    { type: "start", playerIds: ids, soundIds: ["sound-a"] },
    ...ids.map((playerId): GameEvent => ({ type: "ready", playerId })),
    "tick",
  ];

  function revealingGame(game: GameState, ids: string[], totals: number[]): GameState {
    return play(game, [
      ...imitatingSteps(ids),
      ...ids.map(
        (playerId, i): GameEvent => ({
          type: "submit",
          playerId,
          durationMs: 1_000,
          score: score(totals[i] ?? 0),
        }),
      ),
    ]);
  }

  async function rejoinMessages(code: string, sessionToken: string) {
    const back = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
    const messages: ServerMessage[] = [];
    back.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data))));
    await new Promise((resolve) => back.addEventListener("open", resolve, { once: true }));
    back.send(JSON.stringify({ type: "rejoin", payload: { code, sessionToken } }));
    await Bun.sleep(20);
    back.close();
    return messages;
  }

  test("renvoie l'ordre de reveal et les seuls scores révélés à un joueur qui se reconnecte", async () => {
    const host = roomManager.create("Wendy");
    const guest = roomManager.join(host.room.code, "Xavier");
    if (!guest.ok) throw new Error(guest.code);
    host.room.game = revealingGame(host.room.game, [host.playerId, guest.playerId], [70, 40]);
    expect(host.room.game.phase).toBe("reveal");
    const takeUrl = `/rooms/${host.room.code}/rounds/${host.room.game.round?.id}/takes/${guest.playerId}.mp3`;
    const revealedTake = spyOn(takeService, "revealedTakeUrl").mockReturnValue(takeUrl);

    const messages = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(messages.find((m) => m.type === "phase_changed")).toMatchObject({
      payload: {
        phase: "reveal",
        round: {
          revealOrder: [guest.playerId, host.playerId],
          revealedPlayerId: guest.playerId,
          takeUrl,
          revealedScore: score(40),
          scores: { [guest.playerId]: 40 },
        },
        deadline: expect.any(Number),
      },
    });
    expect(revealedTake).toHaveBeenCalledWith(host.room);
    revealedTake.mockRestore();
    expect(messages.map((m) => m.type)).not.toContain("round_results");
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("lance la partie avec le nombre de rounds choisi par l'hôte", async () => {
    const host = roomManager.create("Yann");
    const yann = await openClientInRoom(host.token);
    yann.ws.send(JSON.stringify({ type: "start_game", payload: { rounds: 11 } }));
    expect(await yann.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_MESSAGE" },
    });
    expect(host.room.game.phase).toBe("lobby");

    yann.ws.send(JSON.stringify({ type: "start_game", payload: { rounds: 2 } }));
    expect(await yann.next()).toEqual({ type: "game_started" });
    expect(await yann.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "loading", round: { index: 0, total: 2 } },
    });
    expect(host.room.game.mode.rounds).toBe(3);
    await yann.next();

    yann.ws.send(JSON.stringify({ type: "next" }));
    expect(await yann.next()).toMatchObject({ type: "error", payload: { code: "INVALID_PHASE" } });
    yann.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });

  test("next de l'hôte passe au reveal suivant puis au round suivant", async () => {
    const host = roomManager.create("Zoe");
    const zoe = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Abel");
    if (!guest.ok) throw new Error(guest.code);
    await zoe.next();
    const abel = await openClientInRoom(guest.token);
    const ids = [host.playerId, guest.playerId];
    const ctx = {
      now: Date.now(),
      newId: () => crypto.randomUUID(),
      loadingTimeoutMs: 60_000,
      startDelayMs: 0,
      random: () => 0,
    };
    const tick = (state: GameState): GameEvent => ({
      type: "timeout",
      phase: state.phase,
      stepId: state.round?.stepId ?? "",
    });
    const steps: (GameEvent | "tick")[] = [
      { type: "start", playerIds: ids, soundIds: ["sound-a", "sound-b"], rounds: 2 },
      ...ids.map((playerId): GameEvent => ({ type: "ready", playerId })),
      "tick",
      ...ids.map(
        (playerId): GameEvent => ({
          type: "submit",
          playerId,
          durationMs: 1_000,
          score: score(50),
        }),
      ),
    ];
    host.room.game = steps.reduce(
      (state, step) => transition(state, step === "tick" ? tick(state) : step, ctx).state,
      host.room.game,
    );
    expect(host.room.game.round?.revealIndex).toBe(0);

    abel.ws.send(JSON.stringify({ type: "next" }));
    expect(await abel.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "reveal", round: { revealedPlayerId: host.playerId } },
    });
    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "results" },
    });
    expect(await zoe.next()).toMatchObject({ type: "round_results" });
    expect(await zoe.next()).toMatchObject({
      type: "leaderboard",
      payload: { entries: [{ total: 50 }, { total: 50 }] },
    });
    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "loading", round: { index: 1, total: 2 } },
    });
    zoe.ws.close();
    abel.ws.close();
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("renvoie résultats du round et classement en results, classement final en finished", async () => {
    const host = roomManager.create("Yvonne");
    const guest = roomManager.join(host.room.code, "Zack");
    if (!guest.ok) throw new Error(guest.code);
    const ids = [host.playerId, guest.playerId];
    const results = play(revealingGame(host.room.game, ids, [70, 40]), ["tick", "tick"]);
    expect(results.phase).toBe("results");
    host.room.game = results;

    const roundId = results.round?.id;
    const leaderboard: ServerMessage = {
      type: "leaderboard",
      payload: {
        entries: [
          { playerId: host.playerId, total: 70, bestRound: 70, rank: 1 },
          { playerId: guest.playerId, total: 40, bestRound: 40, rank: 2 },
        ],
      },
    };
    const atResults = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(atResults.slice(-3)).toEqual([
      expect.objectContaining({
        type: "phase_changed",
        payload: expect.objectContaining({
          round: expect.objectContaining({
            revealedScore: null,
            scores: { [host.playerId]: 70, [guest.playerId]: 40 },
          }),
        }),
      }),
      {
        type: "round_results",
        payload: {
          roundId,
          scores: { [host.playerId]: score(70), [guest.playerId]: score(40) },
        },
      },
      leaderboard,
    ]);

    host.room.game = { ...results, phase: "finished" };
    const atFinished = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(atFinished.slice(-2).map((m) => m.type)).toEqual(["phase_changed", "leaderboard"]);
    expect(atFinished.at(-1)).toEqual(leaderboard);
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("score la prise soumise et fixe la deadline du reveal sur features.durationMs", async () => {
    const host = roomManager.create("Agathe");
    const agathe = await openClientInRoom(host.token);
    host.room.game = play(host.room.game, imitatingSteps([host.playerId]));
    host.room.references = new Map([["sound-a", features]]);
    const roundId = host.room.game.round?.id ?? "";
    const take = { ...features, durationMs: 1_234 };

    const before = Date.now();
    agathe.ws.send(
      JSON.stringify({ type: "imitation_submitted", payload: { roundId, features: take } }),
    );
    const reveal = await agathe.next();
    const after = Date.now();
    if (reveal.type !== "phase_changed") throw new Error(reveal.type);
    expect(reveal.payload.phase).toBe("reveal");
    expect(reveal.payload.round?.scores).toEqual({
      [host.playerId]: scoreTake(features, take).total,
    });
    expect(reveal.payload.round?.revealedScore).toEqual(scoreTake(features, take));
    const revealMs = take.durationMs + host.room.game.mode.durations.revealPaddingMs;
    expect(reveal.payload.deadline).toBeGreaterThanOrEqual(before + revealMs);
    expect(reveal.payload.deadline).toBeLessThanOrEqual(after + revealMs);
    agathe.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });

  test("refuse un rejoin avec une session invalide", async () => {
    const host = roomManager.create("Victor");
    const bad = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
    const received: ServerMessage[] = [];
    bad.addEventListener("message", (e) => received.push(JSON.parse(String(e.data))));
    await new Promise((resolve) => bad.addEventListener("open", resolve, { once: true }));
    bad.send(
      JSON.stringify({ type: "rejoin", payload: { code: host.room.code, sessionToken: "nope" } }),
    );
    await new Promise((resolve) => bad.addEventListener("close", resolve, { once: true }));
    expect(received).toMatchObject([{ type: "error", payload: { code: "INVALID_SESSION" } }]);
    roomManager.leave(host.room.code, host.playerId);
  });
});
