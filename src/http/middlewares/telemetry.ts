import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_REQUEST_METHOD_ORIGINAL,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_URL_PATH,
} from "@opentelemetry/semantic-conventions";
import type { MiddlewareHandler } from "hono";
import { instruments } from "../../infra/metrics";
import { tracer } from "../../infra/telemetry";

const knownMethods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "DELETE",
  "CONNECT",
  "OPTIONS",
  "TRACE",
  "PATCH",
]);

// Convention OpenTelemetry : une méthode inconnue devient _OTHER, sinon chaque valeur envoyée
// par un client créerait une nouvelle série de métriques.
export function normalizedMethod(method: string) {
  return knownMethods.has(method) ? method : "_OTHER";
}

export const httpTelemetry: MiddlewareHandler = (c, next) => {
  const method = normalizedMethod(c.req.method);
  const spanAttributes = {
    [ATTR_HTTP_REQUEST_METHOD]: method,
    [ATTR_URL_PATH]: c.req.path,
    ...(method === "_OTHER" && { [ATTR_HTTP_REQUEST_METHOD_ORIGINAL]: c.req.method }),
  };

  return tracer.startActiveSpan(
    method === "_OTHER" ? "HTTP" : method,
    { kind: SpanKind.SERVER, attributes: spanAttributes },
    async (span) => {
      const start = performance.now();
      try {
        await next();
      } finally {
        const { status } = c.res;
        const attributes = {
          [ATTR_HTTP_REQUEST_METHOD]: method,
          [ATTR_HTTP_ROUTE]: c.req.routePath,
          [ATTR_HTTP_RESPONSE_STATUS_CODE]: status,
        };
        span.updateName(`${method === "_OTHER" ? "HTTP" : method} ${c.req.routePath}`);
        span.setAttributes(attributes);
        if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
        instruments().httpRequestDuration.record((performance.now() - start) / 1000, attributes);
      }
    },
  );
};
