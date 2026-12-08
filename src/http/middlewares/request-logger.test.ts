import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { logger } from "../../lib/logger";
import { app } from "../app";

describe("logs des requêtes HTTP", () => {
  const info = spyOn(logger, "info");
  const warn = spyOn(logger, "warn");
  const debug = spyOn(logger, "debug");

  afterEach(() => {
    info.mockClear();
    warn.mockClear();
    debug.mockClear();
  });

  afterAll(() => {
    info.mockRestore();
    warn.mockRestore();
    debug.mockRestore();
  });

  test("logue la requête avec le requestId renvoyé au client", async () => {
    const res = await app.request("/openapi.json");
    const requestId = res.headers.get("x-request-id");
    expect(requestId).toBeTruthy();
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId,
        method: "GET",
        route: "/openapi.json",
        path: "/openapi.json",
        status: 200,
      }),
      "HTTP request",
    );
  });

  test("ignore le X-Request-Id envoyé par le client", async () => {
    const res = await app.request("/openapi.json", { headers: { "X-Request-Id": "forged" } });
    expect(res.headers.get("x-request-id")).not.toBe("forged");
  });

  test("logue les erreurs client en warn", async () => {
    await app.request("/nope");
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ route: null, path: "/nope", status: 404 }),
      "HTTP request",
    );
  });

  test("logue la route paramétrée", async () => {
    await app.request("/rooms/12345/join", { method: "POST" });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ route: "/rooms/:code/join", path: "/rooms/12345/join" }),
      "HTTP request",
    );
  });

  test("relègue /health en debug", async () => {
    await app.request("/health");
    expect(info).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/health" }),
      "HTTP request",
    );
  });

  test("ne logue pas la query string, qui peut porter un token", async () => {
    await app.request("/ws?token=secret-token");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-token");
  });
});
