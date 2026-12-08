import { type Hook, z } from "@hono/zod-openapi";
import { trace } from "@opentelemetry/api";
import type { Env, ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { errorReporter } from "../infra/sentry";
import { logger } from "../lib/logger";

export const errorResponseSchema = z
  .object({ error: z.object({ code: z.string(), message: z.string() }) })
  .openapi("ErrorResponse");

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

export const notFoundHandler: NotFoundHandler = (c) =>
  c.json(errorBody("NOT_FOUND", "Route introuvable"), 404);

export const errorHandler: ErrorHandler = (err, c) => {
  const requestId = c.get("requestId");
  if (err instanceof HTTPException) {
    if (err.status >= 500) errorReporter.capture(err, { requestId });
    return c.json(errorBody("HTTP_ERROR", err.message), err.status);
  }
  logger.error({ err, requestId }, "Unhandled error");
  trace.getActiveSpan()?.recordException(err);
  errorReporter.capture(err, { requestId });
  return c.json(errorBody("INTERNAL_ERROR", "Erreur interne"), 500);
};

export const validationHook: Hook<unknown, Env, string, unknown> = (result, c) => {
  if (result.success) return;
  const message = result.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  return c.json(errorBody("INVALID_REQUEST", message), 400);
};
