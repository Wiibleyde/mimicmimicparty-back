import { createRoute, z } from "@hono/zod-openapi";
import {
  binarySchema,
  errorContent,
  idParams,
  invalidRequest,
  jsonContent,
  rangeHeaders,
} from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import { analysisBusyResponse } from "../sounds/route-definitions";
import { acceptSchema, declineSchema, submissionSchema } from "./schemas";
import { SUBMISSION_STATUSES } from "./types";

const originalAudio = { "audio/*": { schema: binarySchema } };
const notFound = { description: "`SUBMISSION_NOT_FOUND`", content: errorContent };
const alreadyReviewed = {
  description: "`ALREADY_REVIEWED` : la proposition n'est plus en attente",
  content: errorContent,
};

export const listSubmissionsRoute = createRoute({
  method: "get",
  path: "/admin/submissions",
  security: adminSecurity,
  request: { query: pageQuerySchema.extend({ status: z.enum(SUBMISSION_STATUSES).optional() }) },
  responses: {
    200: {
      description: "Propositions, de la plus ancienne à la plus récente (file d'attente)",
      content: jsonContent(pageSchema(submissionSchema)),
    },
    400: invalidRequest,
    ...adminAuthResponses,
  },
});

export const submissionAudioRoute = createRoute({
  method: "get",
  path: "/admin/submissions/{id}/audio",
  security: adminSecurity,
  request: { params: idParams, headers: rangeHeaders },
  responses: {
    200: {
      description: "Fichier envoyé par l'auteur, dans son format d'origine (MP3, WAV, OGG ou FLAC)",
      content: originalAudio,
    },
    206: { description: "Plage demandée par `Range`", content: originalAudio },
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    416: { description: "Plage hors du fichier" },
  },
});

export const acceptSubmissionRoute = createRoute({
  method: "post",
  path: "/admin/submissions/{id}/accept",
  security: adminSecurity,
  request: { params: idParams, body: { required: true, content: jsonContent(acceptSchema) } },
  responses: {
    200: {
      description:
        "Son ajouté à la bibliothèque (features calculées), proposition acceptée, auteur notifié par `/ws/account`",
      content: jsonContent(submissionSchema),
    },
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    409: {
      description: "`ALREADY_REVIEWED`, ou `NAME_TAKEN` : un son porte déjà ce nom",
      content: errorContent,
    },
    413: { description: "`FILE_TOO_LARGE`", content: errorContent },
    415: { description: "`UNSUPPORTED_FORMAT`", content: errorContent },
    422: {
      description:
        "`SUBMISSION_FILE_MISSING`, `INVALID_AUDIO`, `SOUND_TOO_LONG`, `SILENT_SOUND` ou `NO_ONSET`",
      content: errorContent,
    },
    ...analysisBusyResponse,
  },
});

export const declineSubmissionRoute = createRoute({
  method: "post",
  path: "/admin/submissions/{id}/decline",
  security: adminSecurity,
  request: { params: idParams, body: { required: true, content: jsonContent(declineSchema) } },
  responses: {
    200: {
      description:
        "Proposition refusée ou renvoyée pour modification, auteur notifié par `/ws/account`",
      content: jsonContent(submissionSchema),
    },
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    409: alreadyReviewed,
  },
});
