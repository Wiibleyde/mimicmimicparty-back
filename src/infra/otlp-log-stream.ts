import { logs, SeverityNumber } from "@opentelemetry/api";
import {
  ATTR_EXCEPTION_MESSAGE,
  ATTR_EXCEPTION_STACKTRACE,
  ATTR_EXCEPTION_TYPE,
} from "@opentelemetry/semantic-conventions";
import { SERVICE_NAME } from "./telemetry";

const severities: Record<string, SeverityNumber> = {
  trace: SeverityNumber.TRACE,
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
  fatal: SeverityNumber.FATAL,
};

type SerializedError = { type: string; message: string; stack: string };

// pino ne sérialise que les Error : une autre raison de rejet (chaîne, objet) arrive telle quelle.
function exceptionAttributes(err: unknown) {
  if (err === undefined) return {};
  if (typeof err !== "object" || err === null || !("message" in err)) {
    return { [ATTR_EXCEPTION_MESSAGE]: typeof err === "string" ? err : JSON.stringify(err) };
  }
  const { type, message, stack } = err as SerializedError;
  return {
    [ATTR_EXCEPTION_TYPE]: type,
    [ATTR_EXCEPTION_MESSAGE]: message,
    [ATTR_EXCEPTION_STACKTRACE]: stack,
  };
}

// pino écrit de façon synchrone : le span actif au moment de write() est celui du log,
// et l'émetteur OpenTelemetry y rattache le log sans passer traceId et spanId en attributs.
export function otlpLogStream() {
  const otelLogger = logs.getLogger(SERVICE_NAME);
  return {
    write(line: string) {
      const { level, time, msg, pid, hostname, traceId, spanId, err, ...attributes } =
        JSON.parse(line);
      otelLogger.emit({
        timestamp: new Date(time),
        severityNumber: severities[level],
        severityText: level,
        body: msg,
        attributes: { ...attributes, ...exceptionAttributes(err) },
      });
    },
  };
}
