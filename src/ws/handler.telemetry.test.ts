import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { SpanStatusCode } from "@opentelemetry/api";
import { app } from "../http/app";
import { instruments } from "../infra/metrics";
import { useTelemetryExporters } from "../infra/telemetry-fixtures";
import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { websocketHandler } from "./handler";

const { spanNamed } = useTelemetryExporters();

describe("traces et métriques WebSocket", () => {
  let server: ReturnType<typeof Bun.serve>;

  beforeAll(() => {
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
  });

  afterAll(() => server.stop(true));

  async function connect() {
    const { room, playerId, token } = roomManager.create("Alice");
    const ws = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    const messages: string[] = [];
    let waiting: (() => void) | undefined;
    ws.onmessage = (event) => {
      messages.push(event.data);
      waiting?.();
    };
    const nextMessage = async () => {
      while (messages.length === 0) await new Promise<void>((resolve) => (waiting = resolve));
      return JSON.parse(messages.shift() as string);
    };
    await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
    await nextMessage();
    await nextMessage();
    await nextMessage();
    await nextMessage();
    return { ws, nextMessage, code: room.code, playerId };
  }

  test("crée un span par message, nommé d'après son type", async () => {
    const add = spyOn(instruments().wsMessages, "add");
    const client = await connect();
    client.ws.send(JSON.stringify({ type: "ping", payload: { ts: 1 } }));
    await client.nextMessage();

    const span = spanNamed("ws ping");
    expect(span.attributes).toEqual({
      "mimic.room.code": client.code,
      "mimic.player.id": client.playerId,
      "mimic.ws.message.type": "ping",
    });
    expect(add).toHaveBeenCalledWith(1, { "mimic.ws.message.type": "ping" });
    add.mockRestore();
    client.ws.close();
  });

  test("nomme invalid un message illisible", async () => {
    const client = await connect();
    client.ws.send("oops");
    await client.nextMessage();

    expect(spanNamed("ws invalid").status.code).toBe(SpanStatusCode.UNSET);
    client.ws.close();
  });

  test("marque le span en erreur quand le traitement échoue", async () => {
    const client = await connect();
    const start = spyOn(roomManager, "start").mockImplementationOnce(() => {
      throw new Error("kaboom");
    });
    client.ws.send(JSON.stringify({ type: "start_game" }));
    client.ws.send(JSON.stringify({ type: "ping", payload: { ts: 1 } }));
    await client.nextMessage();

    const span = spanNamed("ws start_game");
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.events.map((e) => e.name)).toContain("exception");
    start.mockRestore();
    client.ws.close();
  });

  test("marque le span en erreur quand le traitement asynchrone échoue", async () => {
    const client = await connect();
    const start = spyOn(roomManager, "start").mockImplementationOnce(() =>
      Promise.reject(new Error("kaboom")),
    );
    client.ws.send(JSON.stringify({ type: "start_game" }));
    await client.nextMessage();

    const span = spanNamed("ws start_game");
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.events.map((e) => e.name)).toContain("exception");
    start.mockRestore();
    client.ws.close();
  });

  test("compte les joueurs connectés", async () => {
    const add = spyOn(instruments().connectedPlayers, "add");
    const client = await connect();
    expect(add).toHaveBeenCalledWith(1);

    client.ws.close();
    const disconnected = () => add.mock.calls.some((args) => args.length === 1 && args[0] === -1);
    const deadline = Date.now() + 1_000;
    while (!disconnected() && Date.now() < deadline) await Bun.sleep(5);
    expect(add).toHaveBeenCalledWith(-1);
    add.mockRestore();
  });

  test("compte les messages refusés par le quota", async () => {
    const add = spyOn(instruments().wsMessages, "add");
    const client = await connect();
    const closed = new Promise((resolve) => client.ws.addEventListener("close", resolve));
    for (let i = 0; i <= limits.wsMessages.max; i++) {
      client.ws.send(JSON.stringify({ type: "ping", payload: { ts: i } }));
    }
    await closed;

    expect(add).toHaveBeenCalledWith(1, { "mimic.ws.message.type": "rate_limited" });
    add.mockRestore();
  });
});
