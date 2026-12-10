import { z } from "@hono/zod-openapi";
import type { ImageError } from "../infra/image-upload";
import type { StoredFile } from "../infra/storage";
import { binarySchema, errorContent } from "./openapi";

export const imageErrors = {
  UNSUPPORTED_FORMAT: { status: 415, message: "Formats acceptés : PNG, JPEG, WebP" },
  INVALID_IMAGE: { status: 422, message: "L'image est illisible" },
  IMAGE_DIMENSIONS_TOO_LARGE: { status: 422, message: "L'image dépasse 4096 px de côté" },
} as const satisfies Record<ImageError, { status: number; message: string }>;

const IMAGE_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const webpContent = { "image/webp": { schema: binarySchema } };

export const imageUploadBody = {
  required: true,
  description: "Image PNG, JPEG ou WebP, 2 Mio et 4096 px de côté au plus",
  content: Object.fromEntries(IMAGE_CONTENT_TYPES.map((type) => [type, { schema: binarySchema }])),
};

export const imageUploadErrors = {
  415: { description: "`UNSUPPORTED_FORMAT` : ni PNG, ni JPEG, ni WebP", content: errorContent },
  422: {
    description:
      "`INVALID_IMAGE` (illisible) ou `IMAGE_DIMENSIONS_TOO_LARGE` (plus de 4096 px de côté)",
    content: errorContent,
  },
};

export const webpFileParams = z.object({
  file: z
    .string()
    .regex(/^[0-9a-f-]{36}\.webp$/)
    .openapi({ example: "5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp" }),
});

/** Une image fait quelques Ko : elle est lue en entier en mémoire. Son nom change à chaque envoi, d'où le cache d'un an. */
export async function webpResponse(file: StoredFile) {
  return new Response(await file.slice(0, file.size).arrayBuffer(), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
