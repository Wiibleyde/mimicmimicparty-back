import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams } from "../../http/openapi";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import { analysisBusyResponse } from "./route-definitions";
import { soundFeaturesSchema, soundSchema } from "./schemas";

export const featuresRoute = createRoute({
  method: "get",
  path: "/admin/sounds/{id}/features",
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: "Features de référence du son, celles qu'utilise le scoring en partie",
      content: { "application/json": { schema: z.object({ features: soundFeaturesSchema }) } },
    },
    400: { description: "`INVALID_REQUEST` : id invalide", content: errorContent },
    ...adminAuthResponses,
    404: {
      description: "`SOUND_NOT_FOUND` : id inconnu ou features invalides",
      content: errorContent,
    },
  },
});

export const regenerateFeaturesRoute = createRoute({
  method: "post",
  path: "/admin/sounds/{id}/features/regenerate",
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: "Features recalculées depuis le fichier original",
      content: { "application/json": { schema: soundSchema } },
    },
    400: { description: "`INVALID_REQUEST` : id invalide", content: errorContent },
    ...adminAuthResponses,
    404: { description: "`SOUND_NOT_FOUND`", content: errorContent },
    415: { description: "`UNSUPPORTED_FORMAT`", content: errorContent },
    422: {
      description:
        "`INVALID_AUDIO` (illisible), `SOUND_TOO_LONG` (plus de 15 s), `SILENT_SOUND` (silence) ou `NO_ONSET` (aucune note détectée)",
      content: errorContent,
    },
    ...analysisBusyResponse,
  },
});
