import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { toAccountView } from "./account-view";
import { clearSessionCookie, readSessionCookie, SESSION_COOKIE, setSessionCookie } from "./cookie";
import { currentAccount, loadAccount, requireAccount } from "./middleware";
import { loginRoute, logoutRoute, meRoute, registerRoute } from "./route-definitions";
import { type AccountService, accountService } from "./service";

const registerErrors = {
  EMAIL_TAKEN: "Un compte existe déjà avec cet e-mail",
  PSEUDO_TAKEN: "Ce pseudo est déjà pris",
} as const;

const banMessage = (until: Date | null) =>
  until ? `Compte banni jusqu'au ${until.toISOString()}` : "Compte banni définitivement";

export function createAuthRoutes(service: AccountService) {
  const router = createRouter();
  router.openAPIRegistry.registerComponent("securitySchemes", "sessionCookie", {
    type: "apiKey",
    in: "cookie",
    name: SESSION_COOKIE,
    description: "Cookie `HttpOnly` posé par `/auth/register` et `/auth/login`",
  });
  router.use("/auth/register", rateLimit(limits.registerRate));
  router.use("/auth/login", rateLimit(limits.loginRate));
  router.use("/auth/me", loadAccount(service), requireAccount);

  return router
    .openapi(registerRoute, async (c) => {
      const result = await service.register(c.req.valid("json"));
      if (!result.ok) return c.json(errorBody(result.code, registerErrors[result.code]), 409);
      setSessionCookie(c, result.token);
      return c.json(toAccountView(result.account), 201);
    })
    .openapi(loginRoute, async (c) => {
      const result = await service.login(c.req.valid("json"));
      if (result.ok) {
        setSessionCookie(c, result.token);
        return c.json(toAccountView(result.account), 200);
      }
      if (result.code === "ACCOUNT_BANNED") {
        return c.json(errorBody(result.code, banMessage(result.until)), 403);
      }
      return c.json(errorBody(result.code, "E-mail ou mot de passe incorrect"), 401);
    })
    .openapi(logoutRoute, async (c) => {
      const token = readSessionCookie(c);
      if (token) await service.logout(token);
      clearSessionCookie(c);
      return c.body(null, 204);
    })
    .openapi(meRoute, (c) => c.json(toAccountView(currentAccount(c)), 200));
}

export const authRoutes = createAuthRoutes(accountService);
