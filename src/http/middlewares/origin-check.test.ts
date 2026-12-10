import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { rejectForeignOrigin, requireOriginWithCookie } from "./origin-check";

const ORIGIN = "https://mimic.example";

const app = new Hono()
  .use("/api/*", requireOriginWithCookie({ origin: () => ORIGIN, cookie: "session" }))
  .use(
    "/ws",
    rejectForeignOrigin(() => ORIGIN),
  )
  .all("/api/data", (c) => c.text("ok"))
  .get("/ws", (c) => c.text("ok"));

const request = (path: string, method: string, headers: Record<string, string> = {}) =>
  app.request(path, { method, headers });

describe("requireOriginWithCookie", () => {
  test.each([
    ["sans cookie ni Origin (script, curl)", "POST", {}],
    ["en lecture avec cookie et sans Origin", "GET", { Cookie: "session=abc" }],
    ["avec cookie et la bonne Origin", "DELETE", { Cookie: "session=abc", Origin: ORIGIN }],
  ])("laisse passer une requête %s", async (_, method, headers) => {
    expect((await request("/api/data", method, headers)).status).toBe(200);
  });

  test.each([
    ["sans Origin", { Cookie: "session=abc" }],
    ["d'une autre Origin", { Cookie: "session=abc", Origin: "https://evil.example" }],
  ])("refuse en 403 une modification avec cookie %s", async (_, headers) => {
    const res = await request("/api/data", "POST", headers);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "FORBIDDEN_ORIGIN" } });
  });
});

describe("rejectForeignOrigin", () => {
  test("accepte l'origine du front et un client sans Origin", async () => {
    expect((await request("/ws", "GET", { Origin: ORIGIN })).status).toBe(200);
    expect((await request("/ws", "GET")).status).toBe(200);
  });

  test("refuse une autre origine en 403", async () => {
    expect((await request("/ws", "GET", { Origin: "https://evil.example" })).status).toBe(403);
  });
});
