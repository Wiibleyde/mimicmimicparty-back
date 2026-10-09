import { describe, expect, test } from "bun:test";
import { app } from "./app";

describe("app HTTP", () => {
  test("répond ok sur /health", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("expose le document OpenAPI avec /health", async () => {
    const res = await app.request("/openapi.json");
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { openapi: string; paths: Record<string, { get?: unknown }> };
    expect(doc.openapi).toBe("3.0.0");
    expect(doc.paths["/health"]?.get).toBeDefined();
  });

  test("renvoie 404 sur une route inconnue", async () => {
    const res = await app.request("/nope");
    expect(res.status).toBe(404);
  });
});
