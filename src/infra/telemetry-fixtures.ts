import { beforeEach } from "bun:test";
import { InMemoryLogRecordExporter, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace";

// Un seul SDK par processus de test : le tracer de infra/telemetry garde le premier fournisseur global enregistré.
const exporter = new InMemorySpanExporter();
const logExporter = new InMemoryLogRecordExporter();
new NodeSDK({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
  metricReaders: [],
  logRecordProcessors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
  autoDetectResources: false,
}).start();

export function useTelemetryExporters() {
  beforeEach(() => {
    exporter.reset();
    logExporter.reset();
  });

  function spanNamed(name: string) {
    const span = exporter.getFinishedSpans().find((s) => s.name === name);
    if (!span) {
      const names = exporter.getFinishedSpans().map((s) => s.name);
      throw new Error(`Span ${name} absent (spans : ${names.join(", ")})`);
    }
    return span;
  }

  return { exporter, logExporter, spanNamed };
}
