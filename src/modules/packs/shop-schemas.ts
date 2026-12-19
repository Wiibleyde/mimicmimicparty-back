import { z } from "@hono/zod-openapi";

export const shopPackSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    soundCount: z.number().int(),
    coverUrl: z
      .string()
      .nullable()
      .openapi({ description: "Visuel WebP 512 x 512, `null` sans visuel" }),
    previewUrl: z
      .string()
      .nullable()
      .openapi({ description: "MP3 du premier son actif du pack, `null` sans son actif" }),
    owned: z.boolean(),
  })
  .openapi("ShopPack");
