import { createHash, timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { logger } from "../../lib/logger";
import { loadAccount } from "../auth/middleware";
import type { AccountService } from "../auth/service";
import type { Role } from "../auth/types";
import { hasPermission, type Permission } from "./permissions";

/** `userId` à `null` : appel fait avec `ADMIN_API_KEY`, par un script. */
export type AdminActor = { userId: string | null; role: Role };

declare module "hono" {
  interface ContextVariableMap {
    adminActor: AdminActor | undefined;
  }
}

export type AdminAuthOptions = {
  adminApiKey: () => string | undefined;
  accounts: Pick<AccountService, "authenticate">;
};

const SCRIPT_ACTOR: AdminActor = { userId: null, role: "ADMIN" };

const digest = (value: string) => createHash("sha256").update(value).digest();

function deny(c: Context, status: 401 | 403, code: string, message: string) {
  logger.warn(
    { method: c.req.method, path: c.req.path, status, userId: c.get("account")?.id },
    "Admin access denied",
  );
  return c.json(errorBody(code, message), status);
}

export function adminAuth(
  permission: Permission,
  { adminApiKey, accounts }: AdminAuthOptions,
): MiddlewareHandler[] {
  const authorize: MiddlewareHandler = async (c, next) => {
    if (c.req.header("Authorization") !== undefined) {
      const key = adminApiKey();
      if (!key || !timingSafeEqual(digest(bearerToken(c)), digest(key))) {
        return deny(c, 401, "UNAUTHORIZED", "Clé admin absente ou invalide");
      }
      c.set("adminActor", SCRIPT_ACTOR);
      return next();
    }
    const account = c.get("account");
    if (!account) return deny(c, 401, "UNAUTHENTICATED", "Connexion requise");
    if (!hasPermission(account.role, permission)) {
      return deny(c, 403, "FORBIDDEN", "Ton rôle ne permet pas cette action");
    }
    c.set("adminActor", { userId: account.id, role: account.role });
    await next();
  };
  return [loadAccount(accounts), authorize];
}

export function adminActor(c: Context): AdminActor {
  const actor = c.get("adminActor");
  if (!actor) throw new HTTPException(401, { message: "Connexion requise" });
  return actor;
}
