import { createRoute, z } from "@hono/zod-openapi";
import { binarySchema, errorContent } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { accountViewSchema, pseudoSchema } from "../auth/schemas";

export const AVATAR_FILE = /^[0-9a-f-]{36}\.webp$/;

const IMAGE_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"];
const binary = { schema: binarySchema };

const account = (description: string) => ({
  description,
  content: { "application/json": { schema: accountViewSchema } },
});

export const updateProfileRoute = createRoute({
  method: "patch",
  path: "/me",
  security: sessionSecurity,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ pseudo: pseudoSchema }) } },
    },
  },
  responses: {
    200: account("Profil mis à jour"),
    400: { description: "`INVALID_REQUEST` : pseudo invalide", content: errorContent },
    401: unauthenticated,
    409: { description: "`PSEUDO_TAKEN`", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const uploadAvatarRoute = createRoute({
  method: "post",
  path: "/me/avatar",
  security: sessionSecurity,
  request: {
    body: {
      required: true,
      description: "Image PNG, JPEG ou WebP, 2 Mio et 4096 px de côté au plus",
      content: Object.fromEntries(IMAGE_CONTENT_TYPES.map((type) => [type, binary])),
    },
  },
  responses: {
    200: account("Avatar recadré au carré, redimensionné en 256 px et converti en WebP"),
    401: unauthenticated,
    413: { description: "`AVATAR_TOO_LARGE` : plus de 2 Mio", content: errorContent },
    415: {
      description: "`UNSUPPORTED_FORMAT` : ni PNG, ni JPEG, ni WebP",
      content: errorContent,
    },
    422: {
      description:
        "`INVALID_IMAGE` (illisible) ou `IMAGE_DIMENSIONS_TOO_LARGE` (plus de 4096 px de côté)",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const deleteAvatarRoute = createRoute({
  method: "delete",
  path: "/me/avatar",
  security: sessionSecurity,
  responses: {
    200: account("Avatar supprimé"),
    401: unauthenticated,
  },
});

export const avatarRoute = createRoute({
  method: "get",
  path: "/avatars/{file}",
  request: {
    params: z.object({
      file: z.string().regex(AVATAR_FILE).openapi({
        example: "5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp",
      }),
    }),
  },
  responses: {
    200: { description: "Avatar WebP 256 x 256", content: { "image/webp": binary } },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    404: { description: "`AVATAR_NOT_FOUND`", content: errorContent },
  },
});
