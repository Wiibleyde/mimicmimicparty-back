import { createRoute, z } from "@hono/zod-openapi";
import { imageUploadBody, imageUploadErrors, webpContent, webpFileParams } from "../../http/images";
import { errorContent } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { accountViewSchema, pseudoSchema } from "../auth/schemas";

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
  request: { body: imageUploadBody },
  responses: {
    200: account("Avatar recadré au carré, redimensionné en 256 px et converti en WebP"),
    401: unauthenticated,
    413: { description: "`AVATAR_TOO_LARGE` : plus de 2 Mio", content: errorContent },
    ...imageUploadErrors,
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
  request: { params: webpFileParams },
  responses: {
    200: { description: "Avatar WebP 256 x 256", content: webpContent },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    404: { description: "`AVATAR_NOT_FOUND`", content: errorContent },
  },
});
