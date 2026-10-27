import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_URL_PATH,
} from "@opentelemetry/semantic-conventions";
import type { MiddlewareHandler } from "hono";
import { httpRequestDuration } from "../infra/metrics";
import { tracer } from "../infra/telemetry";

export const httpTelemetry: MiddlewareHandler = (c, next) =>
  tracer.startActiveSpan(
    c.req.method,
    {
      kind: SpanKind.SERVER,
      attributes: { [ATTR_HTTP_REQUEST_METHOD]: c.req.method, [ATTR_URL_PATH]: c.req.path },
    },
    async (span) => {
      const start = performance.now();
      try {
        await next();
      } finally {
        const { status } = c.res;
        const attributes = {
          [ATTR_HTTP_REQUEST_METHOD]: c.req.method,
          [ATTR_HTTP_ROUTE]: c.req.routePath,
          [ATTR_HTTP_RESPONSE_STATUS_CODE]: status,
        };
        span.updateName(`${c.req.method} ${c.req.routePath}`);
        span.setAttributes(attributes);
        if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
        httpRequestDuration.record((performance.now() - start) / 1000, attributes);
      }
    },
  );
