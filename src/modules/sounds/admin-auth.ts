import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { bearerToken } from "../../http/bearer-token";
import { errorBody, notFoundHandler } from "../../http/errors";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function adminAuth(adminApiKey: () => string | undefined): MiddlewareHandler {
  return async (c, next) => {
    const key = adminApiKey();
    if (!key) return notFoundHandler(c);
    if (!timingSafeEqual(digest(bearerToken(c)), digest(key))) {
      return c.json(errorBody("UNAUTHORIZED", "Clé admin absente ou invalide"), 401);
    }
    await next();
  };
}
