import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { soundFileResponses } from "./route-definitions";
import { nameSchema, soundFileSchema } from "./schemas";

const playbackUrlSchema = z.string().openapi({
  example: "/sounds/0b7e2429-9b5b-4844-83a1-ec353260dce0/playback.mp3",
});

const librarySoundSchema = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Chat" }),
    category: z.string().nullable().openapi({ example: "animaux" }),
    durationMs: z.number().int(),
    playbackUrl: playbackUrlSchema,
  })
  .openapi("LibrarySound");

const personalSoundSchema = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Mon rire" }),
    durationMs: z.number().int(),
    playbackUrl: playbackUrlSchema,
    createdAt: z.iso.datetime(),
  })
  .openapi("PersonalSound");

export const librarySoundsRoute = createRoute({
  method: "get",
  path: "/sounds",
  security: sessionSecurity,
  request: {
    query: pageQuerySchema.extend({
      packId: z.uuid().optional(),
      category: z.string().trim().min(1).optional(),
    }),
  },
  responses: {
    200: {
      description:
        "Une page des sons actifs de la bibliothèque, à ajouter à un pack personnel, du plus récent au plus ancien",
      content: jsonContent(
        pageSchema(librarySoundSchema).extend({ categories: z.array(z.string()) }),
      ),
    },
    400: invalidRequest,
    401: unauthenticated,
  },
});

export const uploadPersonalSoundRoute = createRoute({
  method: "post",
  path: "/me/sounds",
  security: sessionSecurity,
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": { schema: z.object({ file: soundFileSchema, name: nameSchema }) },
      },
    },
  },
  responses: {
    201: {
      description:
        "Son personnel ajouté, features de scoring calculées. Visible seulement dans les packs personnels",
      content: jsonContent(personalSoundSchema),
    },
    400: invalidRequest,
    401: unauthenticated,
    403: { description: "`ACCOUNT_MUTED` : le compte est rendu muet", content: errorContent },
    409: {
      description: "`TOO_MANY_SOUNDS` : 50 sons personnels déjà envoyés",
      content: errorContent,
    },
    ...soundFileResponses,
    429: {
      description: "`TOO_MANY_REQUESTS` : plus de 20 envois par heure pour ce compte",
      content: errorContent,
    },
  },
});

export const personalSoundsRoute = createRoute({
  method: "get",
  path: "/me/sounds",
  security: sessionSecurity,
  responses: {
    200: {
      description: "Sons personnels du compte, du plus récent au plus ancien",
      content: jsonContent(z.object({ sounds: z.array(personalSoundSchema) })),
    },
    401: unauthenticated,
  },
});

export const deletePersonalSoundRoute = createRoute({
  method: "delete",
  path: "/me/sounds/{id}",
  security: sessionSecurity,
  request: { params: idParams },
  responses: {
    204: { description: "Son supprimé et retiré des packs personnels qui le contenaient" },
    400: invalidRequest,
    401: unauthenticated,
    404: {
      description: "`SOUND_NOT_FOUND` : aucun son personnel de ce compte",
      content: errorContent,
    },
    409: {
      description: "`SOUND_REPORTED` : un signalement de ce son attend la modération",
      content: errorContent,
    },
  },
});
