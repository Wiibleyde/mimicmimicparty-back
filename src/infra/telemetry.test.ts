import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { Hono } from "hono";
import { roomManager } from "../game/runtime/room-manager";
import { app } from "../http/app";
import { httpTelemetry, normalizedMethod } from "../http/telemetry";
import { errorHandler } from "../lib/errors";
import { limits } from "../lib/limits";
import { traceContext } from "../lib/logger";
import { websocketHandler } from "../ws/handler";
import { instruments } from "./metrics";
import { tracer } from "./telemetry";

const exporter = new InMemorySpanExporter();
const sdk = new NodeSDK({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
  metricReaders: [],
  logRecordProcessors: [],
  autoDetectResources: false,
});

beforeAll(() => sdk.start());

afterAll(async () => {
  await sdk.shutdown();
  trace.disable();
  context.disable();
});

afterEach(() => exporter.reset());

function spanNamed(name: string) {
  const span = exporter.getFinishedSpans().find((s) => s.name === name);
  if (!span) {
    const names = exporter.getFinishedSpans().map((s) => s.name);
    throw new Error(`Span ${name} absent (spans : ${names.join(", ")})`);
  }
  return span;
}

describe("traces et métriques HTTP", () => {
  test("crée un span serveur nommé d'après la route", async () => {
    const record = spyOn(instruments().httpRequestDuration, "record");
    await app.request("/health");

    const span = spanNamed("GET /health");
    expect(span.kind).toBe(SpanKind.SERVER);
    expect(span.attributes).toMatchObject({
      "http.request.method": "GET",
      "http.route": "/health",
      "http.response.status_code": 200,
    });
    expect(span.status.code).toBe(SpanStatusCode.UNSET);
    expect(record).toHaveBeenCalledWith(expect.any(Number), {
      "http.request.method": "GET",
      "http.route": "/health",
      "http.response.status_code": 200,
    });
    record.mockRestore();
  });

  test("ramène une méthode hors de la liste standard à _OTHER", () => {
    expect(normalizedMethod("GET")).toBe("GET");
    expect(normalizedMethod("PATCH")).toBe("PATCH");
    expect(normalizedMethod("PROPFIND")).toBe("_OTHER");
  });

  test("marque le span en erreur sur une exception non gérée", async () => {
    const failingApp = new Hono()
      .use(httpTelemetry)
      .get("/boom", () => {
        throw new Error("boom");
      })
      .onError(errorHandler);
    await failingApp.request("/boom");

    const span = spanNamed("GET /boom");
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.events.map((e) => e.name)).toContain("exception");
  });
});

describe("contexte de trace dans les logs", () => {
  test("ajoute traceId et spanId quand un span est actif", () => {
    tracer.startActiveSpan("test", (span) => {
      const { traceId, spanId } = span.spanContext();
      expect(traceContext()).toEqual({ traceId, spanId });
      span.end();
    });
  });

  test("n'ajoute rien hors d'un span", () => {
    expect(traceContext()).toEqual({});
  });
});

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
