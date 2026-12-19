import { createRoute, z } from "@hono/zod-openapi";
import {
  errorContent,
  idParams,
  invalidRequest,
  jsonContent,
  mp3Content,
  rangeHeaders,
  roomCodeSchema,
} from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import { createReportSchema, reportSchema, resolveReportSchema } from "./schemas";
import { REPORT_STATUSES } from "./types";

export const createReportRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/reports",
  security: [{ sessionToken: [] }],
  request: {
    params: z.object({ code: roomCodeSchema }),
    body: { required: true, content: jsonContent(createReportSchema) },
  },
  responses: {
    201: {
      description: "Signalement enregistré",
      content: jsonContent(z.object({ id: z.uuid() })),
    },
    400: { description: "`INVALID_REQUEST` ou `CANNOT_REPORT_SELF`", content: errorContent },
    401: {
      description: "`INVALID_SESSION` : `sessionToken` absent ou invalide",
      content: errorContent,
    },
    404: {
      description:
        "`ROOM_NOT_FOUND`, `PLAYER_NOT_FOUND` ou `SOUND_NOT_IN_ROOM` (son absent de cette partie)",
      content: errorContent,
    },
    409: {
      description: "`ALREADY_REPORTED` : ce joueur a déjà un signalement ouvert sur cette cible",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const listReportsRoute = createRoute({
  method: "get",
  path: "/admin/reports",
  security: adminSecurity,
  request: { query: pageQuerySchema.extend({ status: z.enum(REPORT_STATUSES).optional() }) },
  responses: {
    200: {
      description: "Signalements, du plus ancien au plus récent (file d'attente)",
      content: jsonContent(pageSchema(reportSchema)),
    },
    400: invalidRequest,
    ...adminAuthResponses,
  },
});

export const reportAudioRoute = createRoute({
  method: "get",
  path: "/admin/reports/{id}/audio",
  security: adminSecurity,
  request: { params: idParams, headers: rangeHeaders },
  responses: {
    200: { description: "Imitation signalée", content: mp3Content },
    206: { description: "Plage demandée par `Range`", content: mp3Content },
    400: invalidRequest,
    ...adminAuthResponses,
    404: { description: "`REPORT_NOT_FOUND` ou aucune imitation conservée", content: errorContent },
    416: { description: "Plage hors du fichier" },
  },
});

export const resolveReportRoute = createRoute({
  method: "post",
  path: "/admin/reports/{id}/resolve",
  security: adminSecurity,
  request: {
    params: idParams,
    body: { required: true, content: jsonContent(resolveReportSchema) },
  },
  responses: {
    200: {
      description:
        "`DISMISS` classe sans suite ; `DELETE_CONTENT` supprime l'imitation conservée ou désactive le son ; `SANCTION` sanctionne le compte signalé",
      content: jsonContent(reportSchema),
    },
    400: invalidRequest,
    401: adminAuthResponses[401],
    403: {
      description: "`FORBIDDEN`, `CANNOT_SANCTION_SELF` ou `INSUFFICIENT_RANK`",
      content: errorContent,
    },
    404: { description: "`REPORT_NOT_FOUND` ou `USER_NOT_FOUND`", content: errorContent },
    409: { description: "`REPORT_ALREADY_HANDLED`", content: errorContent },
    422: {
      description:
        "`NOTHING_TO_DELETE` (aucun contenu conservé) ou `TARGET_NOT_SANCTIONABLE` (invité ou son de la bibliothèque)",
      content: errorContent,
    },
  },
});
