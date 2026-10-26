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
  let playerId: string;
  let token: string;
  const inbox: ServerMessage[] = [];
  const waiters: ((message: ServerMessage) => void)[] = [];

  function next(): Promise<ServerMessage> {
    const message = inbox.shift();
    if (message) return Promise.resolve(message);
    return new Promise((resolve) => waiters.push(resolve));
  }

  beforeAll(async () => {
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
    ({ playerId, token } = roomManager.create("Alice"));
    ws = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage;
      const waiter = waiters.shift();
      if (waiter) waiter(message);
      else inbox.push(message);
    };
    await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  });

  afterAll(() => {
    ws.close();
    server.stop(true);
  });

  test("envoie un welcome avec l'id du joueur à la connexion", async () => {
    expect(await next()).toEqual({ type: "welcome", payload: { clientId: playerId } });
  });

  test("répond pong à un ping", async () => {
    ws.send(JSON.stringify({ type: "ping", payload: { ts: 123 } }));
    expect(await next()).toEqual({ type: "pong", payload: { ts: 123 } });
  });

  test("accepte un message binaire", async () => {
    ws.send(new TextEncoder().encode(JSON.stringify({ type: "ping", payload: { ts: 7 } })));
    expect(await next()).toEqual({ type: "pong", payload: { ts: 7 } });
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
