import { describe, expect, test } from "bun:test";
import { limits } from "../lib/limits";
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

  test("sert Swagger UI sur /docs", async () => {
    const res = await app.request("/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("/openapi.json");
  });

  test("autorise l'origine du front via CORS", async () => {
    const res = await app.request("/health", { headers: { Origin: "http://localhost:5173" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
  });

  test("ajoute les en-têtes de sécurité", async () => {
    const res = await app.request("/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(res.headers.get("strict-transport-security")).toBeTruthy();
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  test("refuse un corps trop volumineux avec un 413 JSON", async () => {
    const res = await app.request("/rooms/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nickname: "a".repeat(limits.bodyMaxBytes) }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });

  test("répond au preflight CORS", async () => {
    const res = await app.request("/health", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "GET" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
  });
});
