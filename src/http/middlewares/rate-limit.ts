import { getConnInfo } from "@hono/bun";
import type { Context, MiddlewareHandler } from "hono";
import { env } from "../../lib/env";
import type { RateWindow } from "../../lib/limits";
import { createClientIpResolver, ipRateKey } from "../client-ip";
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
  const ip = resolveClientIp(remoteAddress(c), headerValue);
  return ip && ipRateKey(ip);
}

/** `key` regroupe les requêtes comptées ensemble ; sans clé, la requête n'est pas limitée. */
export function rateLimit(
  { max, windowMs }: RateWindow,
  key: (c: Context) => string | undefined = clientIp,
): MiddlewareHandler {
  const windows = new Map<string, Window>();

  setInterval(() => {
    const now = Date.now();
    for (const [id, window] of windows) if (window.resetAt <= now) windows.delete(id);
  }, windowMs).unref();

  return async (c, next) => {
    const id = key(c);
    if (!id) return next();

    const now = Date.now();
    let window = windows.get(id);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs };
      windows.set(id, window);
    }
    window.count++;

    if (window.count > max) {
      c.header("Retry-After", String(Math.ceil((window.resetAt - now) / 1000)));
      return c.json(errorBody("TOO_MANY_REQUESTS", "Trop de requêtes, réessaie plus tard"), 429);
    }
    return next();
  };
}
