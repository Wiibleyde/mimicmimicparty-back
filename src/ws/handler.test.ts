import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { openClient, server, useWsServer } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

describe("serveur WebSocket", () => {
  useWsServer();

  let ws: WebSocket;
  let next: () => Promise<ServerMessage>;
  let playerId: string;
  let token: string;

  beforeAll(async () => {
    ({ playerId, token } = roomManager.create("Alice"));
    ({ ws, next } = await openClient(token));
  });

  afterAll(() => {
    ws.close();
  });

  test("envoie un welcome, la liste des joueurs puis les réglages à la connexion", async () => {
    expect(await next()).toEqual({ type: "welcome", payload: { clientId: playerId } });
    expect(await next()).toEqual({
      type: "players_updated",
      payload: {
        hostId: playerId,
        players: [
          {
            id: playerId,
            nickname: "Alice",
            color: "chart-1",
            userId: null,
            avatarUrl: null,
            lobbyReady: false,
            connected: true,
            voiceMuted: false,
          },
        ],
      },
    });
    expect(await next()).toEqual({
      type: "settings_updated",
      payload: { packIds: [], mode: "classic", voiceChatMode: "between_rounds" },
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
});
