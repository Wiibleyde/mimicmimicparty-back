import { describe, expect, test } from "bun:test";
import { SeverityNumber } from "@opentelemetry/api";
import pino from "pino";
import { otlpLogStream } from "./otlp-log-stream";
import { tracer } from "./telemetry";
import { useTelemetryExporters } from "./telemetry-fixtures";

const { logExporter } = useTelemetryExporters();

describe("export des logs en OTLP", () => {
  const otlpLogger = pino(
    {
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    otlpLogStream(),
  );

  test("envoie le log rattaché au span actif, ses champs en attributs", () => {
    tracer.startActiveSpan("test", (span) => {
      otlpLogger.warn({ roomCode: "12345" }, "Game start refused");
      span.end();

      const [record] = logExporter.getFinishedLogRecords();
      expect(record?.body).toBe("Game start refused");
      expect(record?.severityNumber).toBe(SeverityNumber.WARN);
      expect(record?.attributes).toEqual({ roomCode: "12345" });
      expect(record?.spanContext?.traceId).toBe(span.spanContext().traceId);
    });
  });

  test("traduit une erreur en attributs exception.*", () => {
    otlpLogger.error({ err: new Error("boom") }, "Unhandled error");

    const [record] = logExporter.getFinishedLogRecords();
    expect(record?.attributes).toMatchObject({
      "exception.type": "Error",
      "exception.message": "boom",
      "exception.stacktrace": expect.stringContaining("boom"),
    });
  });

  test("garde la raison d'un rejet qui n'est pas une Error", () => {
    otlpLogger.fatal({ err: "connexion perdue" }, "Uncaught error");
    otlpLogger.fatal({ err: { code: 42 } }, "Uncaught error");

    const [text, object] = logExporter.getFinishedLogRecords();
    expect(text?.attributes).toEqual({ "exception.message": "connexion perdue" });
    expect(object?.attributes).toEqual({ "exception.message": '{"code":42}' });
  });
});
