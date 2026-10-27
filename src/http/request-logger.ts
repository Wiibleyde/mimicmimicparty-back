import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { logger } from "../lib/logger";

const quietPaths = new Set(["/health"]);

export const requestLogger: MiddlewareHandler = async (c, next) => {
  const start = performance.now();
  await next();
  const { status } = c.res;
  const level =
    status >= 500
      ? "error"
      : status >= 400
        ? "warn"
        : quietPaths.has(c.req.path)
          ? "debug"
          : "info";
  logger[level](
    {
      requestId: c.get("requestId"),
      method: c.req.method,
      // Les middlewares app.use sont en ALL : sans route de méthode, aucune route n'a répondu (404).
      route: matchedRoutes(c).findLast((r) => r.method !== "ALL")?.path ?? null,
      path: c.req.path,
      status,
      durationMs: Math.round(performance.now() - start),
    },
    "HTTP request",
  );
};
