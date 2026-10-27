import { afterEach, describe, expect, test } from "bun:test";
import { env } from "../../lib/env";
import { limits } from "../../lib/limits";
import { app } from "../app";

function from(address: string) {
  return { server: { requestIP: () => ({ address, family: "IPv4", port: 1234 }) } };
}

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
  afterEach(() => {
    env.trustProxy = false;
  });

  test("répond 429 au-delà du seuil de création de salle, par IP", async () => {
    for (let i = 0; i < limits.createRoomRate.max; i++) {
      expect((await createRoom(from("10.0.0.1"))).status).toBe(201);
    }
    const res = await createRoom(from("10.0.0.1"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(await res.json()).toMatchObject({ error: { code: "TOO_MANY_REQUESTS" } });

    expect((await createRoom(from("10.0.0.2"))).status).toBe(201);
  });

  test("ne limite pas une requête dont l'IP est inconnue", async () => {
    for (let i = 0; i <= limits.createRoomRate.max; i++) {
      expect((await createRoom({})).status).toBe(201);
    }
  });

  test("lit X-Forwarded-For derrière un reverse proxy de confiance", async () => {
    env.trustProxy = true;
    const proxy = from("172.16.0.1");
    for (let i = 0; i < limits.createRoomRate.max; i++) {
      await createRoom(proxy, { "X-Forwarded-For": "203.0.113.1, 172.16.0.1" });
    }
    expect((await createRoom(proxy, { "X-Forwarded-For": "203.0.113.1" })).status).toBe(429);
    expect((await createRoom(proxy, { "X-Forwarded-For": "203.0.113.2" })).status).toBe(201);
  });

  test("ignore X-Forwarded-For sans TRUST_PROXY", async () => {
    for (let i = 0; i < limits.createRoomRate.max; i++) {
      await createRoom(from("10.0.0.3"), { "X-Forwarded-For": `198.51.100.${i}` });
    }
    const res = await createRoom(from("10.0.0.3"), { "X-Forwarded-For": "198.51.100.99" });
    expect(res.status).toBe(429);
  });
});
