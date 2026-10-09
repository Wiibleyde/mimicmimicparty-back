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

  test("accepte un join_room en retirant les espaces", () => {
    expect(
      parseClientMessage('{"type":"join_room","payload":{"code":" abcd ","nickname":" Alice "}}'),
    ).toEqual({
      ok: true,
      message: { type: "join_room", payload: { code: "abcd", nickname: "Alice" } },
    });
  });

  test("accepte un create_room en retirant les espaces", () => {
    expect(parseClientMessage('{"type":"create_room","payload":{"nickname":" Alice "}}')).toEqual({
      ok: true,
      message: { type: "create_room", payload: { nickname: "Alice" } },
    });
  });

  test("rejette un create_room sans pseudo", () => {
    expect(parseClientMessage('{"type":"create_room","payload":{}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un join_room avec un pseudo vide ou trop long", () => {
    for (const nickname of ["  ", "a".repeat(21)]) {
      expect(
        parseClientMessage(
          JSON.stringify({ type: "join_room", payload: { code: "ABCD", nickname } }),
        ),
      ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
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
  const inbox: ServerMessage[] = [];
  const waiters: ((message: ServerMessage) => void)[] = [];

  function next(): Promise<ServerMessage> {
    const message = inbox.shift();
    if (message) return Promise.resolve(message);
    return new Promise((resolve) => waiters.push(resolve));
  }

  beforeAll(async () => {
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
    ws = new WebSocket(`ws://localhost:${server.port}/ws`);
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

  test("envoie un welcome à la connexion", async () => {
    const message = await next();
    expect(message.type).toBe("welcome");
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

  test("renvoie ROOM_NOT_FOUND pour un code inconnu", async () => {
    ws.send(JSON.stringify({ type: "join_room", payload: { code: "00000", nickname: "Alice" } }));
    expect(await next()).toMatchObject({ type: "error", payload: { code: "ROOM_NOT_FOUND" } });
  });

  test("rejoint une salle existante, une seule fois", async () => {
    const { code } = roomManager.create({ id: "host", nickname: "Hote" });
    ws.send(JSON.stringify({ type: "join_room", payload: { code, nickname: "Alice" } }));
    expect(await next()).toMatchObject({
      type: "room_joined",
      payload: { code, hostId: "host", players: [{ nickname: "Hote" }, { nickname: "Alice" }] },
    });

    ws.send(JSON.stringify({ type: "join_room", payload: { code, nickname: "Bob" } }));
    expect(await next()).toMatchObject({ type: "error", payload: { code: "ALREADY_IN_ROOM" } });
    ws.send(JSON.stringify({ type: "create_room", payload: { nickname: "Bob" } }));
    expect(await next()).toMatchObject({ type: "error", payload: { code: "ALREADY_IN_ROOM" } });
  });

  test("crée une salle avec un code à 5 chiffres, le créateur est l'hôte", async () => {
    const host = new WebSocket(`ws://localhost:${server.port}/ws`);
    const messages: ServerMessage[] = [];
    const received = new Promise<void>((resolve) => {
      host.onmessage = (event) => {
        messages.push(JSON.parse(event.data));
        if (messages.length === 2) resolve();
      };
    });
    await new Promise((resolve) => host.addEventListener("open", resolve, { once: true }));
    host.send(JSON.stringify({ type: "create_room", payload: { nickname: "Alice" } }));
    await received;
    host.close();

    const [welcome, created] = messages;
    if (welcome?.type !== "welcome" || created?.type !== "room_joined") throw new Error();
    const { clientId } = welcome.payload;
    expect(created.payload.code).toMatch(/^\d{5}$/);
    expect(created.payload).toMatchObject({
      playerId: clientId,
      hostId: clientId,
      players: [{ id: clientId, nickname: "Alice" }],
    });
  });

  test("refuse une requête HTTP classique sur /ws", async () => {
    const res = await fetch(`http://localhost:${server.port}/ws`);
    expect(res.status).toBe(426);
    expect(await res.json()).toMatchObject({ error: { code: "UPGRADE_REQUIRED" } });
  });
});
