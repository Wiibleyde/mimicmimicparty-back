import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { roomManager } from "../game/runtime/room-manager";
import { app } from "../http/app";
import { websocketHandler } from "./handler";
import { parseClientMessage, type ServerMessage } from "./protocol";

describe("parseClientMessage", () => {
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

  test("rejette un JSON invalide", () => {
    expect(parseClientMessage("not json")).toMatchObject({ ok: false, code: "INVALID_JSON" });
  });

  test("rejette un type inconnu", () => {
    expect(parseClientMessage('{"type":"nope"}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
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
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
    ({ playerId, token } = roomManager.create("Alice"));
    ({ ws, next } = await openClient(token));
  });

  afterAll(() => {
    ws.close();
    server.stop(true);
  });

  test("envoie un welcome puis la liste des joueurs à la connexion", async () => {
    expect(await next()).toEqual({ type: "welcome", payload: { clientId: playerId } });
    expect(await next()).toEqual({
      type: "players_updated",
      payload: { hostId: playerId, players: [{ id: playerId, nickname: "Alice" }] },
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
    const host = roomManager.create("Frank");
    const frank = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Grace");
    if (!guest.ok) throw new Error(guest.code);
    const frankPlayer = { id: host.playerId, nickname: "Frank" };
    const gracePlayer = { id: guest.playerId, nickname: "Grace" };
    expect(await frank.next()).toEqual({
      type: "players_updated",
      payload: { hostId: host.playerId, players: [frankPlayer, gracePlayer] },
    });

    const grace = await openClientInRoom(guest.token);
    frank.ws.close();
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
    expect(await heidi.next()).toEqual({ type: "game_started" });
    expect(await ivan.next()).toEqual({ type: "game_started" });

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toMatchObject({
      type: "error",
      payload: { code: "GAME_ALREADY_STARTED" },
    });
    heidi.ws.close();
    ivan.ws.close();
  });

  test("retire le joueur de sa salle à la déconnexion", async () => {
    const { room, token } = roomManager.create("Dave");
    const host = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    await new Promise((resolve) => host.addEventListener("open", resolve, { once: true }));
    host.close();
    await new Promise((resolve) => host.addEventListener("close", resolve, { once: true }));
    await Bun.sleep(10);
    expect(roomManager.join(room.code, "Eve")).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
  });
});
