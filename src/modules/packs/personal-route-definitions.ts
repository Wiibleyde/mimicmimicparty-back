import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import {
  newPersonalPackSchema,
  personalPackPatchSchema,
  personalPackSchema,
  personalPackSoundsSchema,
} from "./personal-schemas";

export const personalPackResponse = (description: string) => ({
  description,
  content: jsonContent(personalPackSchema),
});
export const personalPackNotFound = {
  description: "`PACK_NOT_FOUND` : aucun pack personnel de ce compte",
  content: errorContent,
};
const tooManyRequests = {
  description: "`TOO_MANY_REQUESTS` : trop d'actions par minute pour ce compte",
  content: errorContent,
};
export const jsonBody = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: jsonContent(schema),
});
const nameTaken = {
  description: "`PACK_NAME_TAKEN` : un de tes packs porte déjà ce nom",
  content: errorContent,
};
export const me = { security: sessionSecurity } as const;
export const mutationResponses = { 401: unauthenticated, 429: tooManyRequests } as const;

export const listPersonalPacksRoute = createRoute({
  ...me,
  method: "get",
  path: "/me/packs",
  responses: {
    200: {
      description: "Packs personnels du compte, par nom",
      content: jsonContent(z.object({ packs: z.array(personalPackSchema) })),
    },
    401: unauthenticated,
  },
});

export const createPersonalPackRoute = createRoute({
  ...me,
  method: "post",
  path: "/me/packs",
  request: { body: jsonBody(newPersonalPackSchema) },
  responses: {
    201: personalPackResponse("Pack personnel créé, privé et vide"),
    400: invalidRequest,
    ...mutationResponses,
    409: {
      description: "`PACK_NAME_TAKEN`, ou `TOO_MANY_PACKS` : 20 packs personnels déjà créés",
      content: errorContent,
    },
  },
});

export const getPersonalPackRoute = createRoute({
  ...me,
  method: "get",
  path: "/me/packs/{id}",
  request: { params: idParams },
  responses: {
    200: personalPackResponse("Pack personnel"),
    400: invalidRequest,
    401: unauthenticated,
    404: personalPackNotFound,
  },
});

export const updatePersonalPackRoute = createRoute({
  ...me,
  method: "patch",
  path: "/me/packs/{id}",
  request: { params: idParams, body: jsonBody(personalPackPatchSchema) },
  responses: {
    200: personalPackResponse("Pack modifié. Repasser en `PRIVATE` retire l'accès aux amis"),
    400: invalidRequest,
    ...mutationResponses,
    404: personalPackNotFound,
    409: nameTaken,
  },
});

export const setPersonalPackSoundsRoute = createRoute({
  ...me,
  method: "put",
  path: "/me/packs/{id}/sounds",
  request: { params: idParams, body: jsonBody(personalPackSoundsSchema) },
  responses: {
    200: personalPackResponse(
      "Sons du pack remplacés, dans l'ordre donné : sons de la bibliothèque ou sons personnels du compte",
    ),
    400: invalidRequest,
    ...mutationResponses,
    404: personalPackNotFound,
    422: {
      description: "`UNKNOWN_SOUNDS` : son inconnu ou son personnel d'un autre compte",
      content: errorContent,
    },
  },
});

export const deletePersonalPackRoute = createRoute({
  ...me,
  method: "delete",
  path: "/me/packs/{id}",
  request: { params: idParams },
  responses: {
    204: { description: "Pack supprimé, ses sons restent" },
    400: invalidRequest,
    ...mutationResponses,
    404: personalPackNotFound,
  },
});
