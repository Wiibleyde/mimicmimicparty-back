import { metrics, trace } from "@opentelemetry/api";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { PrismaInstrumentation } from "@prisma/instrumentation";
import { env } from "../lib/env";

export const SERVICE_NAME = "mimicmimicparty-back";

// Les exporteurs lisent OTEL_EXPORTER_OTLP_ENDPOINT et y ajoutent eux-mêmes /v1/traces, /v1/metrics et /v1/logs.
const sdk = env.otlpEndpoint
  ? new NodeSDK({
      serviceName: SERVICE_NAME,
      traceExporter: new OTLPTraceExporter(),
      metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
      logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
      instrumentations: [new PrismaInstrumentation()],
    })
  : undefined;

sdk?.start();

const SHUTDOWN_TIMEOUT_MS = 3_000;

// Docker envoie SIGKILL 10 s après SIGTERM : un collecteur qui ne répond pas ne doit pas bloquer l'arrêt.
export async function shutdownTelemetry() {
  if (!sdk) return;
  await Promise.race([sdk.shutdown(), Bun.sleep(SHUTDOWN_TIMEOUT_MS)]);
}

export const tracer = trace.getTracer(SERVICE_NAME);
// Contrairement au tracer, le meter n'a pas de proxy : un instrument créé avant sdk.start() reste inactif.
// D'où un meter obtenu à la demande, et des instruments créés au premier usage (src/infra/metrics.ts).
export const meter = () => metrics.getMeter(SERVICE_NAME);

export const telemetryAttributes = {
  roomCode: "mimic.room.code",
  playerId: "mimic.player.id",
  wsMessageType: "mimic.ws.message.type",
} as const;
