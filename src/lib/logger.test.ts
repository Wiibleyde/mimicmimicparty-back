import { describe, expect, test } from "bun:test";
import { tracer } from "../infra/telemetry";
import { useTelemetryExporters } from "../infra/telemetry-fixtures";
import { traceContext } from "./logger";

useTelemetryExporters();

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
