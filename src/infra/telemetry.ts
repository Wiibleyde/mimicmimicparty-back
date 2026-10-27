import { metrics, trace } from "@opentelemetry/api";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { PrismaInstrumentation } from "@prisma/instrumentation";
import { env } from "../lib/env";

const SERVICE_NAME = "mimicmimicparty-back";

// Les exporteurs lisent OTEL_EXPORTER_OTLP_ENDPOINT et y ajoutent eux-mêmes /v1/traces et /v1/metrics.
const sdk = env.otlpEndpoint
  ? new NodeSDK({
      serviceName: SERVICE_NAME,
      traceExporter: new OTLPTraceExporter(),
      metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
      instrumentations: [new PrismaInstrumentation()],
    })
  : undefined;

sdk?.start();

export async function shutdownTelemetry() {
  await sdk?.shutdown();
}

export const tracer = trace.getTracer(SERVICE_NAME);
// Contrairement au tracer, le meter n'a pas de proxy : il doit être obtenu après sdk.start().
export const meter = metrics.getMeter(SERVICE_NAME);

export const telemetryAttributes = {
  roomCode: "mimic.room.code",
  playerId: "mimic.player.id",
  wsMessageType: "mimic.ws.message.type",
} as const;
