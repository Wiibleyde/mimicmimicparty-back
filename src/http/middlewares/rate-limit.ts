import { getConnInfo } from "@hono/bun";
import type { Context, MiddlewareHandler } from "hono";
import { env } from "../../lib/env";
import type { RateWindow } from "../../lib/limits";
import { createClientIpResolver } from "../client-ip";
import { errorBody } from "../errors";

type Window = { count: number; resetAt: number };

const resolveClientIp = createClientIpResolver({
  header: env.clientIpHeader,
  trustedProxies: env.trustedProxies,
});

function remoteAddress(c: Context) {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

function clientIp(c: Context): string | undefined {
  const headerValue = env.clientIpHeader ? c.req.header(env.clientIpHeader) : undefined;
  return resolveClientIp(remoteAddress(c), headerValue);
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
