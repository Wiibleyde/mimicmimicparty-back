import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { errorBody } from "../errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireOriginWithCookie({
  origin,
  cookie,
}: {
  origin: () => string;
  cookie: string;
}): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method) || !getCookie(c, cookie)) return next();
    if (c.req.header("Origin") !== origin()) {
      return c.json(errorBody("FORBIDDEN_ORIGIN", "Origine de la requête refusée"), 403);
    }
    await next();
  };
}

export function rejectForeignOrigin(origin: () => string): MiddlewareHandler {
  return async (c, next) => {
    const received = c.req.header("Origin");
    if (received !== undefined && received !== origin()) {
      return c.json(errorBody("FORBIDDEN_ORIGIN", "Origine de la requête refusée"), 403);
    }
    await next();
  };
}
