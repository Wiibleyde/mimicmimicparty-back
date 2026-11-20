import { describe, expect, spyOn, test } from "bun:test";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { Hono } from "hono";
import { instruments } from "../../infra/metrics";
import { useTelemetryExporters } from "../../infra/telemetry-fixtures";
import { app } from "../app";
import { errorHandler } from "../errors";
import { httpTelemetry, normalizedMethod } from "./telemetry";

const { spanNamed } = useTelemetryExporters();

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
