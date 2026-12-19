import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { errorBody } from "../../http/errors";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "./cookie";
import type { AccountService } from "./service";
import type { Account } from "./types";

declare module "hono" {
  interface ContextVariableMap {
    account: Account | undefined;
  }
}

export function loadAccount(service: Pick<AccountService, "authenticate">): MiddlewareHandler {
  return async (c, next) => {
    const token = readSessionCookie(c);
    if (token) {
      const authenticated = await service.authenticate(token);
      if (!authenticated) clearSessionCookie(c);
      else if (authenticated.renewed) setSessionCookie(c, token);
      c.set("account", authenticated?.account);
    }
    await next();
  };
}

export const requireAccount: MiddlewareHandler = async (c, next) => {
  if (!c.get("account")) return c.json(errorBody("UNAUTHENTICATED", "Connexion requise"), 401);
  await next();
};

export function currentAccount(c: Context): Account {
  const account = c.get("account");
  if (!account) throw new HTTPException(401, { message: "Connexion requise" });
  return account;
}

export const accountRateKey = (c: Context) => c.get("account")?.id;
