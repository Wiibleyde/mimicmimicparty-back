import { createRoute } from "@hono/zod-openapi";
import { errorContent, invalidRequest, jsonContent } from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { soundFileResponses } from "../sounds/route-definitions";
import { mySubmissionSchema, submitSchema } from "./schemas";

export const submitSoundRoute = createRoute({
  method: "post",
  path: "/submissions",
  security: sessionSecurity,
  request: {
    body: { required: true, content: { "multipart/form-data": { schema: submitSchema } } },
  },
  responses: {
    201: {
      description:
        "Proposition enregistrée en `PENDING`, fichier d'origine conservé tel quel jusqu'à la modération",
      content: jsonContent(mySubmissionSchema),
    },
    400: invalidRequest,
    401: unauthenticated,
    403: {
      description: "`ACCOUNT_MUTED` : le compte est rendu muet (sanction `MUTE` en cours)",
      content: errorContent,
    },
    409: {
      description:
        "`DUPLICATE_SOUND` : même fichier (empreinte SHA-256) qu'un son de la bibliothèque ou qu'une proposition en attente ou acceptée ; `TOO_MANY_PENDING` : 10 propositions déjà en attente pour ce compte",
      content: errorContent,
    },
    ...soundFileResponses,
    429: {
      description: "`TOO_MANY_REQUESTS` : plus de 10 envois par heure pour ce compte",
      content: errorContent,
    },
  },
});

export const mySubmissionsRoute = createRoute({
  method: "get",
  path: "/me/submissions",
  security: sessionSecurity,
  request: { query: pageQuerySchema },
  responses: {
    200: {
      description: "Propositions du compte connecté, de la plus récente à la plus ancienne",
      content: jsonContent(pageSchema(mySubmissionSchema)),
    },
    400: invalidRequest,
    401: unauthenticated,
  },
});
