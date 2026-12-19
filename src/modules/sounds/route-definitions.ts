import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, mp3Content, rangeHeaders } from "../../http/openapi";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import {
  aliasesSchema,
  categorySchema,
  listSoundsQuerySchema,
  nameSchema,
  soundFileSchema,
  soundPageSchema,
  soundSchema,
} from "./schemas";

export const analysisBusyResponse = {
  503: {
    description: "`SERVER_BUSY` : trop d'analyses de sons en attente, réessayer",
    content: errorContent,
  },
};

export const soundFileResponses = {
  ...analysisBusyResponse,
  413: { description: "`FILE_TOO_LARGE` : plus de 5 Mio", content: errorContent },
  415: {
    description:
      "`UNSUPPORTED_FORMAT` : format réel (lu par ffprobe, pas l'extension ni le type MIME) ni MP3, ni WAV, ni OGG, ni FLAC ; `HTTP_ERROR` si le corps n'est pas en multipart",
    content: errorContent,
  },
  422: {
    description:
      "`INVALID_AUDIO` (illisible), `SOUND_TOO_LONG` (plus de 15 s), `SILENT_SOUND` (silence) ou `NO_ONSET` (aucune note détectée)",
    content: errorContent,
  },
};

const soundContent = { "application/json": { schema: soundSchema } };

export const addSoundRoute = createRoute({
  method: "post",
  path: "/admin/sounds",
  security: adminSecurity,
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: soundFileSchema,
            name: nameSchema,
            aliases: z
              .string()
              .optional()
              .openapi({ description: "Séparés par des virgules", example: "miaou,matou" }),
            category: categorySchema.optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: { description: "Son ajouté, features calculées", content: soundContent },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...adminAuthResponses,
    409: {
      description: "`NAME_TAKEN` : un son porte déjà ce nom (casse ignorée)",
      content: errorContent,
    },
    ...soundFileResponses,
  },
});

export const listSoundsRoute = createRoute({
  method: "get",
  path: "/admin/sounds",
  security: adminSecurity,
  request: { query: listSoundsQuerySchema },
  responses: {
    200: {
      description: "Une page de sons, actifs ou non, du plus récent au plus ancien",
      content: { "application/json": { schema: soundPageSchema } },
    },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...adminAuthResponses,
  },
});

export const updateSoundRoute = createRoute({
  method: "patch",
  path: "/admin/sounds/{id}",
  security: adminSecurity,
  request: {
    params: idParams,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              name: nameSchema.optional(),
              aliases: aliasesSchema.optional(),
              category: categorySchema.nullable().optional(),
              active: z.boolean().optional(),
            })
            .refine((patch) => Object.keys(patch).length > 0, {
              message: "au moins un champ à modifier",
            }),
        },
      },
    },
  },
  responses: {
    200: { description: "Son modifié", content: soundContent },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...adminAuthResponses,
    404: { description: "`SOUND_NOT_FOUND`", content: errorContent },
    409: { description: "`NAME_TAKEN` : un autre son porte déjà ce nom", content: errorContent },
  },
});

export const playbackRoute = createRoute({
  method: "get",
  path: "/sounds/{id}/playback.mp3",
  request: { params: idParams, headers: rangeHeaders },
  responses: {
    200: {
      description: "MP3 de lecture du son (mono, volume normalisé), actif ou non",
      content: mp3Content,
    },
    206: { description: "Plage demandée par `Range`, avec `Content-Range`", content: mp3Content },
    400: { description: "`INVALID_REQUEST` : id invalide", content: errorContent },
    404: { description: "`SOUND_NOT_FOUND`", content: errorContent },
    416: { description: "Plage hors du fichier, avec `Content-Range: bytes */<taille>`" },
  },
});
