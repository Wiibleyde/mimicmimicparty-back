import { createRoute, type z } from "@hono/zod-openapi";
import { errorContent } from "../../http/openapi";
import { accountViewSchema, credentialsSchema, registrationSchema } from "./schemas";

export const sessionSecurity = [{ sessionCookie: [] }];

const jsonBody = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});

const account = (description: string) => ({
  description,
  content: { "application/json": { schema: accountViewSchema } },
});

export const unauthenticated = {
  description: "`UNAUTHENTICATED` : pas de session valide",
  content: errorContent,
};

export const registerRoute = createRoute({
  method: "post",
  path: "/auth/register",
  request: { body: jsonBody(registrationSchema) },
  responses: {
    201: account("Compte créé, cookie de session posé"),
    400: { description: "E-mail, mot de passe ou pseudo invalide", content: errorContent },
    409: { description: "`EMAIL_TAKEN` ou `PSEUDO_TAKEN`", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const loginRoute = createRoute({
  method: "post",
  path: "/auth/login",
  request: { body: jsonBody(credentialsSchema) },
  responses: {
    200: account("Connecté, cookie de session posé"),
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    401: {
      description: "`INVALID_CREDENTIALS` : e-mail inconnu ou mot de passe faux",
      content: errorContent,
    },
    403: {
      description: "`ACCOUNT_BANNED`, avec la fin du ban dans le message s'il est temporaire",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const logoutRoute = createRoute({
  method: "post",
  path: "/auth/logout",
  security: sessionSecurity,
  responses: { 204: { description: "Session supprimée et cookie effacé" } },
});

export const meRoute = createRoute({
  method: "get",
  path: "/auth/me",
  security: sessionSecurity,
  responses: {
    200: account("Compte connecté"),
    401: unauthenticated,
  },
});
