import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { limits } from "../../lib/limits";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import {
  sanctionInputSchema,
  sanctionSchema,
  userDetailsSchema,
  userSummarySchema,
} from "./schemas";

const rankForbidden = {
  description:
    "`FORBIDDEN` (rôle), `CANNOT_SANCTION_SELF`, ou `INSUFFICIENT_RANK` : le compte visé a un rôle égal ou supérieur",
  content: errorContent,
};
const userNotFound = { description: "`USER_NOT_FOUND`", content: errorContent };

export const searchUsersRoute = createRoute({
  method: "get",
  path: "/admin/users",
  security: adminSecurity,
  request: {
    query: pageQuerySchema.extend({
      query: z
        .string()
        .trim()
        .max(limits.adminSearchMaxLength)
        .optional()
        .openapi({ description: "Partie du pseudo ou de l'e-mail, ou id exact" }),
    }),
  },
  responses: {
    200: {
      description: "Comptes, du plus récent au plus ancien",
      content: jsonContent(pageSchema(userSummarySchema)),
    },
    400: invalidRequest,
    ...adminAuthResponses,
  },
});

export const userDetailsRoute = createRoute({
  method: "get",
  path: "/admin/users/{id}",
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: "Fiche du compte et historique de ses sanctions",
      content: jsonContent(userDetailsSchema),
    },
    400: invalidRequest,
    ...adminAuthResponses,
    404: userNotFound,
  },
});

export const sanctionRoute = createRoute({
  method: "post",
  path: "/admin/users/{id}/sanctions",
  security: adminSecurity,
  request: {
    params: idParams,
    body: { required: true, content: jsonContent(sanctionInputSchema) },
  },
  responses: {
    201: {
      description:
        "Sanction appliquée. Un ban supprime les sessions du compte, ferme ses connexions et le retire de ses salles",
      content: jsonContent(sanctionSchema),
    },
    400: invalidRequest,
    401: adminAuthResponses[401],
    403: rankForbidden,
    404: userNotFound,
  },
});

export const liftRestrictionsRoute = createRoute({
  method: "delete",
  path: "/admin/users/{id}/restrictions",
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    204: { description: "Ban et mute levés ; l'historique des sanctions est conservé" },
    400: invalidRequest,
    401: adminAuthResponses[401],
    403: rankForbidden,
    404: userNotFound,
  },
});
