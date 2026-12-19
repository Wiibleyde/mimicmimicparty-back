import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { unauthenticated } from "../auth/route-definitions";
import {
  jsonBody,
  me,
  mutationResponses,
  personalPackNotFound,
  personalPackResponse,
} from "./personal-route-definitions";
import { shareCodeSchema, sharedPackSchema } from "./personal-schemas";

export const createShareCodeRoute = createRoute({
  ...me,
  method: "post",
  path: "/me/packs/{id}/share-code",
  request: { params: idParams },
  responses: {
    200: personalPackResponse(
      "Nouveau code de partage. Un ancien code ne marche plus, les joueurs qui l'avaient saisi gardent l'accès",
    ),
    400: invalidRequest,
    ...mutationResponses,
    404: personalPackNotFound,
  },
});

export const revokeShareCodeRoute = createRoute({
  ...me,
  method: "delete",
  path: "/me/packs/{id}/share-code",
  request: { params: idParams },
  responses: {
    200: personalPackResponse(
      "Code supprimé : les joueurs qui l'avaient saisi perdent l'accès. L'accès des amis dépend de `visibility`",
    ),
    400: invalidRequest,
    ...mutationResponses,
    404: personalPackNotFound,
  },
});

export const listSharedPacksRoute = createRoute({
  ...me,
  method: "get",
  path: "/me/shared-packs",
  responses: {
    200: {
      description:
        "Packs personnels d'autres joueurs jouables par ce compte : saisis avec un code, ou d'un ami en `FRIENDS`",
      content: jsonContent(z.object({ packs: z.array(sharedPackSchema) })),
    },
    401: unauthenticated,
  },
});

export const joinSharedPackRoute = createRoute({
  ...me,
  method: "post",
  path: "/me/shared-packs",
  request: { body: jsonBody(shareCodeSchema) },
  responses: {
    200: {
      description: "Accès au pack obtenu (sans effet sur son propre pack)",
      content: jsonContent(sharedPackSchema),
    },
    400: invalidRequest,
    401: unauthenticated,
    404: { description: "`PACK_NOT_FOUND` : aucun pack avec ce code", content: errorContent },
    429: {
      description: "`TOO_MANY_REQUESTS` : plus de 10 codes saisis par minute pour ce compte",
      content: errorContent,
    },
  },
});

export const leaveSharedPackRoute = createRoute({
  ...me,
  method: "delete",
  path: "/me/shared-packs/{id}",
  request: { params: idParams },
  responses: {
    204: { description: "Pack retiré des packs partagés du compte" },
    400: invalidRequest,
    ...mutationResponses,
    404: {
      description: "`PACK_NOT_FOUND` : ce compte n'a pas saisi le code de ce pack",
      content: errorContent,
    },
  },
});
