import { trace } from "@opentelemetry/api";
import pino from "pino";
import { otlpLogStream } from "../infra/otlp-log-stream";
import { env } from "./env";

export function traceContext() {
  const span = trace.getActiveSpan();
  if (!span) return {};
  const { traceId, spanId } = span.spanContext();
  return { traceId, spanId };
}

// pino-pretty est une dépendance de dev : absent de l'image de production, d'où l'import dynamique.
async function consoleStream() {
  if (env.nodeEnv !== "development") return pino.destination(1);
  const { default: pretty } = await import("pino-pretty");
  return pretty({ translateTime: "SYS:HH:MM:ss.l", ignore: "pid,hostname", singleLine: true });
}

// Le logger filtre déjà selon LOG_LEVEL : chaque flux reçoit tout ce qu'il laisse passer.
const streams: pino.StreamEntry[] = [{ level: "trace", stream: await consoleStream() }];
if (env.otlpEndpoint) streams.push({ level: "trace", stream: otlpLogStream() });

export const logger = pino(
  {
    level: env.logLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
    mixin: traceContext,
  },
  pino.multistream(streams),
);
