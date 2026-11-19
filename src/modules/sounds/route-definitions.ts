import { createRoute, z } from "@hono/zod-openapi";
import { binarySchema, errorContent, rangeHeaders } from "../../http/openapi";
import {
  aliasesSchema,
  categorySchema,
  nameSchema,
  soundFeaturesSchema,
  soundSchema,
} from "./schemas";

const soundContent = { "application/json": { schema: soundSchema } };
const authResponses = {
  401: { description: "`UNAUTHORIZED` : clé admin absente ou fausse", content: errorContent },
  404: { description: "`NOT_FOUND` : `ADMIN_API_KEY` n'est pas configurée", content: errorContent },
} as const;
const security = [{ adminApiKey: [] }];
const idParams = z.object({ id: z.uuid() });
const mp3Content = { "audio/mpeg": { schema: binarySchema } };

export const addSoundRoute = createRoute({
  method: "post",
  path: "/admin/sounds",
  security,
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: z.file().openapi({
              type: "string",
              format: "binary",
              description: "MP3, WAV, OGG ou FLAC, 15 s et 5 Mio maximum",
            }),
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
    ...authResponses,
    409: {
      description: "`NAME_TAKEN` : un son porte déjà ce nom (casse ignorée)",
      content: errorContent,
    },
    413: { description: "`FILE_TOO_LARGE` : plus de 5 Mio", content: errorContent },
    415: {
      description:
        "`UNSUPPORTED_FORMAT` : ni MP3, ni WAV, ni OGG, ni FLAC ; `HTTP_ERROR` si le corps n'est pas en multipart",
      content: errorContent,
    },
    422: {
      description:
        "`INVALID_AUDIO` (illisible), `SOUND_TOO_LONG` (plus de 15 s), `SILENT_SOUND` (silence) ou `NO_ONSET` (aucune note détectée)",
      content: errorContent,
    },
  },
});

export const listSoundsRoute = createRoute({
  method: "get",
  path: "/admin/sounds",
  security,
  responses: {
    200: {
      description: "Tous les sons, actifs ou non, du plus récent au plus ancien",
      content: { "application/json": { schema: z.object({ sounds: z.array(soundSchema) }) } },
    },
    ...authResponses,
  },
});

export const featuresRoute = createRoute({
  method: "get",
  path: "/admin/sounds/{id}/features",
  security,
  request: { params: idParams },
  responses: {
    200: {
      description: "Features de référence du son, celles qu'utilise le scoring en partie",
      content: { "application/json": { schema: z.object({ features: soundFeaturesSchema }) } },
    },
    400: { description: "`INVALID_REQUEST` : id invalide", content: errorContent },
    401: authResponses[401],
    404: {
      description:
        "`SOUND_NOT_FOUND` (id inconnu ou features invalides), ou `NOT_FOUND` si `ADMIN_API_KEY` n'est pas configurée",
      content: errorContent,
    },
  },
});

export const updateSoundRoute = createRoute({
  method: "patch",
  path: "/admin/sounds/{id}",
  security,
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
    ...authResponses,
    404: {
      description: "`SOUND_NOT_FOUND`, ou `NOT_FOUND` si `ADMIN_API_KEY` n'est pas configurée",
      content: errorContent,
    },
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
