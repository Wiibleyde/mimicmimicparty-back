import { z } from "@hono/zod-openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { limits } from "../../lib/limits";

export const soundSchema = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Chat" }),
    aliases: z.array(z.string()).openapi({ example: ["miaou"] }),
    category: z.string().nullable().openapi({ example: "animaux" }),
    durationMs: z.number().int(),
    featuresVersion: z.number().int(),
    active: z.boolean().openapi({ description: "`false` : retiré du tirage" }),
    packs: z.array(z.object({ id: z.uuid(), name: z.string() })).openapi({
      description: "Packs qui contiennent le son",
    }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    playbackUrl: z.string().openapi({
      description: "Chemin du MP3 de lecture sur cette API, public",
      example: "/sounds/0b7e2429-9b5b-4844-83a1-ec353260dce0/playback.mp3",
    }),
  })
  .openapi("Sound");

export const soundFeaturesSchema = z
  .object({
    version: z.number().int(),
    sampleRate: z.number().int().openapi({ example: 16000 }),
    hopMs: z.number().int().openapi({ example: 10 }),
    durationMs: z.number(),
    pitch: z.array(z.number().nullable()).openapi({
      description: "Demi-ton MIDI par trame de `hopMs`, `null` si non voisée",
      example: [null, 57.02, 57.1],
    }),
    onsets: z.array(z.number()).openapi({ description: "Attaques en ms", example: [120, 480] }),
  })
  .openapi("SoundFeatures");

export const soundFileSchema = z.file().openapi({
  type: "string",
  format: "binary",
  description: "MP3, WAV, OGG ou FLAC, 15 s et 5 Mio maximum",
});

export const nameSchema = z.string().trim().min(1).max(limits.soundNameMaxLength);
export const categorySchema = z.string().trim().max(limits.soundCategoryMaxLength);
export const aliasesSchema = z
  .array(z.string().trim().min(1).max(limits.soundNameMaxLength))
  .max(limits.soundAliasesMax);

export function parseAliases(value: string | undefined): string[] {
  const list = (value ?? "").split(",").map((alias) => alias.trim());
  return [...new Set(list.filter(Boolean))];
}

export const listSoundsQuerySchema = pageQuerySchema.extend({
  packId: z.uuid().optional(),
  category: z.string().trim().min(1).optional(),
  active: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

export const soundPageSchema = pageSchema(soundSchema).extend({
  categories: z.array(z.string()).openapi({
    description: "Catégories de tous les sons, pour alimenter le filtre",
    example: ["animaux"],
  }),
});
