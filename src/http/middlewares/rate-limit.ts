import { getConnInfo } from "@hono/bun";
import type { Context, MiddlewareHandler } from "hono";
import { env } from "../../lib/env";
import { errorBody } from "../../lib/errors";
import type { RateWindow } from "../../lib/limits";

type Window = { count: number; resetAt: number };

export function clientIp(c: Context): string | undefined {
  if (env.trustProxy) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

export function rateLimit({ max, windowMs }: RateWindow): MiddlewareHandler {
  const windows = new Map<string, Window>();

  setInterval(() => {
    const now = Date.now();
    for (const [ip, window] of windows) if (window.resetAt <= now) windows.delete(ip);
  }, windowMs).unref();

  return async (c, next) => {
    const ip = clientIp(c);
    if (!ip) return next();

    const now = Date.now();
    let window = windows.get(ip);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs };
      windows.set(ip, window);
    }
    window.count++;

    if (window.count > max) {
      c.header("Retry-After", String(Math.ceil((window.resetAt - now) / 1000)));
      return c.json(errorBody("TOO_MANY_REQUESTS", "Trop de requêtes, réessaie plus tard"), 429);
    }
    return next();
  };
}
