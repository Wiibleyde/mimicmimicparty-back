import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { packNameSchema, soundIdsSchema } from "./schemas";
import { SHARE_CODE_PATTERN } from "./share-code";
import { PACK_VISIBILITY } from "./types";

const visibilitySchema = z.enum(PACK_VISIBILITY).openapi({
  description:
    "`PRIVATE` : le propriétaire et les joueurs qui ont saisi le code ; `FRIENDS` : aussi tous ses amis",
});

const previewUrlSchema = z.string().nullable().openapi({
  description: "MP3 du premier son actif du pack, `null` si le pack n'en a aucun",
  example: "/sounds/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69/playback.mp3",
});

export const personalPackSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    visibility: visibilitySchema,
    shareCode: z.string().nullable().openapi({
      description: "Code à transmettre pour partager le pack, `null` si aucun code n'est actif",
      example: "K7M2QX9P",
    }),
    soundIds: z.array(z.uuid()).openapi({ description: "Dans l'ordre du pack" }),
    activeSoundCount: z.number().int(),
    previewUrl: previewUrlSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("PersonalPack");

export const sharedPackSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    owner: z.object({ id: z.uuid(), pseudo: z.string() }),
    soundCount: z.number().int().openapi({ description: "Sons actifs" }),
    previewUrl: previewUrlSchema,
  })
  .openapi("SharedPack");

export const newPersonalPackSchema = z.object({ name: packNameSchema }).openapi("NewPersonalPack");

export const personalPackPatchSchema = z
  .object({ name: packNameSchema.optional(), visibility: visibilitySchema.optional() })
  .refine((patch) => Object.keys(patch).length > 0, { message: "au moins un champ à modifier" })
  .openapi("PersonalPackPatch");

export const personalPackSoundsSchema = z
  .object({ soundIds: soundIdsSchema(limits.personalPackSoundsMax) })
  .openapi("PersonalPackSounds");

export const shareCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(SHARE_CODE_PATTERN)
      .openapi({ example: "K7M2QX9P" }),
  })
  .openapi("PackShareCode");
