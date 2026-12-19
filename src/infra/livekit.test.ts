import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { AccessToken, TokenVerifier } from "livekit-server-sdk";
import { createVoiceServer } from "./livekit";

const API_KEY = "devkey";
const API_SECRET = "test-secret-of-at-least-32-characters";

const calls: { method: string; body: Record<string, unknown> }[] = [];
let refusal: { status: number; code: string } | undefined;
let api: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  api = Bun.serve({
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname.split("/").pop() ?? "";
      calls.push({ method, body: (await request.json()) as Record<string, unknown> });
      if (refusal) {
        return Response.json({ code: refusal.code, msg: "refused" }, { status: refusal.status });
      }
      return Response.json({});
    },
  });
});

afterAll(() => api.stop(true));

beforeEach(() => {
  calls.length = 0;
  refusal = undefined;
});

const voiceServer = () =>
  createVoiceServer({
    url: "ws://localhost:7880",
    apiUrl: `http://localhost:${api.port}`,
    apiKey: API_KEY,
    apiSecret: API_SECRET,
  });

describe("jeton", () => {
  test("limité à une salle, une identité et une minute, sans droit de parole", async () => {
    const token = await voiceServer().joinToken("12345", "alice");
    const claims = await new TokenVerifier(API_KEY, API_SECRET).verify(token);
    expect(claims.sub).toBe("alice");
    expect(claims.video).toEqual({
      roomJoin: true,
      room: "12345",
      canPublish: false,
      canPublishData: false,
      canSubscribe: true,
    });
    expect((claims.exp ?? 0) * 1000 - Date.now()).toBeLessThanOrEqual(60_000);
  });
});

describe("API de LiveKit", () => {
  test.each([
    [["microphone"], { canPublish: true, canPublishSources: ["MICROPHONE"] }],
    [["camera"], { canPublish: true, canPublishSources: ["CAMERA"] }],
    [[], {}],
  ] as const)("droits pour %p : seulement ces sources", async (sources, rights) => {
    await voiceServer().setPublishSources("12345", "alice", [...sources]);
    expect(calls).toEqual([
      {
        method: "UpdateParticipant",
        body: {
          room: "12345",
          identity: "alice",
          permission: { canSubscribe: true, ...rights },
        },
      },
    ]);
  });

  test("un participant déjà parti n'est pas une erreur, une panne en est une", async () => {
    refusal = { status: 404, code: "not_found" };
    await voiceServer().setPublishSources("12345", "alice", []);
    await voiceServer().removeParticipant("12345", "alice");
    await voiceServer().closeRoom("12345");

    refusal = { status: 500, code: "internal" };
    expect(voiceServer().setPublishSources("12345", "alice", [])).rejects.toThrow();
  });
});

describe("webhook", () => {
  const body = JSON.stringify({
    event: "participant_joined",
    room: { name: "12345" },
    participant: { identity: "alice", sid: "PA_1" },
  });

  function sign(payload: string, secret = API_SECRET) {
    const token = new AccessToken(API_KEY, secret);
    token.sha256 = createHash("sha256").update(payload).digest("base64");
    return token.toJwt();
  }

  test("lit un événement signé", async () => {
    const event = await voiceServer().readWebhook(body, await sign(body));
    expect(event.participant?.identity).toBe("alice");
  });

  test("refuse un corps modifié, une autre clé ou une signature absente", async () => {
    const server = voiceServer();
    expect(server.readWebhook(body.replace("alice", "eve"), await sign(body))).rejects.toThrow();
    const forged = await sign(body, "another-secret-of-at-least-32-characters");
    expect(server.readWebhook(body, forged)).rejects.toThrow();
    expect(server.readWebhook(body, undefined)).rejects.toThrow();
  });
});
