import { describe, expect, spyOn, test } from "bun:test";
import { Hono } from "hono";
import { limits } from "../../lib/limits";
import { accountRepository } from "../../modules/auth/service";
import { fromAddress } from "../../testing/client-address";
import { app } from "../app";
import { rateLimit } from "./rate-limit";

spyOn(accountRepository, "findByPseudo").mockResolvedValue(null);

function createRoom(bindings: object, headers: Record<string, string> = {}) {
  return app.request(
    "/rooms/create",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ nickname: "Alice" }),
    },
    bindings,
  );
}

describe("limite de débit HTTP", () => {
  test("répond 429 au-delà du seuil de création de salle, par IP", async () => {
    for (let i = 0; i < limits.createRoomRate.max; i++) {
      expect((await createRoom(fromAddress("10.0.0.1"))).status).toBe(201);
    }
    const res = await createRoom(fromAddress("10.0.0.1"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(await res.json()).toMatchObject({ error: { code: "TOO_MANY_REQUESTS" } });

    expect((await createRoom(fromAddress("10.0.0.2"))).status).toBe(201);
  });

  test("ne limite pas une requête dont l'IP est inconnue", async () => {
    for (let i = 0; i <= limits.createRoomRate.max; i++) {
      expect((await createRoom({})).status).toBe(201);
    }
  });

  test("ignore X-Forwarded-For sans CLIENT_IP_HEADER", async () => {
    for (let i = 0; i < limits.createRoomRate.max; i++) {
      await createRoom(fromAddress("10.0.0.3"), { "X-Forwarded-For": `198.51.100.${i}` });
    }
    const res = await createRoom(fromAddress("10.0.0.3"), { "X-Forwarded-For": "198.51.100.99" });
    expect(res.status).toBe(429);
  });
});

describe("limite de débit avec une clé choisie", () => {
  const limited = new Hono()
    .use(rateLimit({ max: 1, windowMs: 60_000 }, (c) => c.req.header("X-Account")))
    .get("/", (c) => c.text("ok"));
  const get = (account: string | undefined, address: string) =>
    limited.request(
      "/",
      { headers: account ? { "X-Account": account } : {} },
      fromAddress(address),
    );

  test("compte par clé, quelle que soit l'IP", async () => {
    expect((await get("alice", "10.0.1.1")).status).toBe(200);
    expect((await get("alice", "10.0.1.2")).status).toBe(429);
    expect((await get("bob", "10.0.1.1")).status).toBe(200);
  });

  test("ne limite pas une requête sans clé", async () => {
    expect((await get(undefined, "10.0.1.3")).status).toBe(200);
    expect((await get(undefined, "10.0.1.3")).status).toBe(200);
  });
});
