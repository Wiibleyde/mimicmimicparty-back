import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { PACK_ACCESS } from "./types";

export const packNameSchema = z.string().trim().min(1).max(limits.packNameMaxLength);

export const soundIdsSchema = (max: number) =>
  z
    .array(z.uuid())
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, { message: "sons en double" });

const accessSchema = z.enum(PACK_ACCESS).openapi({
  description: "`FREE` : ouvert à tous ; `SHOP` : réservé aux joueurs qui l'ont obtenu en boutique",
});

export const packSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    accessType: accessSchema,
    published: z.boolean(),
    soundIds: z.array(z.uuid()).openapi({ description: "Dans l'ordre du pack" }),
    activeSoundCount: z.number().int(),
    coverUrl: z
      .string()
      .nullable()
      .openapi({ example: "/pack-covers/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp" }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("Pack");

export const publicPackSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    accessType: accessSchema,
    soundCount: z.number().int(),
    coverUrl: z
      .string()
      .nullable()
      .openapi({ description: "Visuel WebP 512 x 512, `null` sans visuel" }),
    previewUrl: z.string().openapi({
      description: "MP3 du premier son actif du pack, pour l'aperçu",
      example: "/sounds/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69/playback.mp3",
    }),
  })
  .openapi("PublicPack");

export const newPackSchema = z
  .object({ name: packNameSchema, accessType: accessSchema.default("FREE") })
  .openapi("NewPack");

export const packPatchSchema = z
  .object({
    name: packNameSchema.optional(),
    accessType: accessSchema.optional(),
    published: z.boolean().optional().openapi({
      description: "Publier exige au moins un son actif. Une salle déjà lancée garde ses sons.",
    }),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: "au moins un champ à modifier" })
  .openapi("PackPatch");

export const packSoundsSchema = z
  .object({ soundIds: soundIdsSchema(limits.packSoundsMax) })
  .openapi("PackSounds");
