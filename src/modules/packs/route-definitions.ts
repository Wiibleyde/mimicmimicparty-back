import { createRoute, z } from "@hono/zod-openapi";
import { imageUploadBody, imageUploadErrors, webpContent, webpFileParams } from "../../http/images";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";
import {
  newPackSchema,
  packPatchSchema,
  packSchema,
  packSoundsSchema,
  publicPackSchema,
} from "./schemas";

const body = <T extends z.ZodType>(schema: T) => ({ required: true, content: jsonContent(schema) });
const notFound = { description: "`PACK_NOT_FOUND`", content: errorContent };
const nameTaken = { description: "`PACK_NAME_TAKEN`", content: errorContent };
const empty = {
  description: "`PACK_EMPTY` : un pack publié garde au moins un son actif",
  content: errorContent,
};
const pack = (description: string) => ({ description, content: jsonContent(packSchema) });
const admin = { security: adminSecurity } as const;

export const listPacksRoute = createRoute({
  ...admin,
  method: "get",
  path: "/admin/packs",
  responses: {
    200: {
      description: "Tous les packs, par nom",
      content: jsonContent(z.object({ packs: z.array(packSchema) })),
    },
    ...adminAuthResponses,
  },
});

export const createPackRoute = createRoute({
  ...admin,
  method: "post",
  path: "/admin/packs",
  request: { body: body(newPackSchema) },
  responses: {
    201: pack("Pack créé, non publié et vide"),
    400: invalidRequest,
    ...adminAuthResponses,
    409: nameTaken,
  },
});

export const getPackRoute = createRoute({
  ...admin,
  method: "get",
  path: "/admin/packs/{id}",
  request: { params: idParams },
  responses: { 200: pack("Pack"), 400: invalidRequest, ...adminAuthResponses, 404: notFound },
});

export const updatePackRoute = createRoute({
  ...admin,
  method: "patch",
  path: "/admin/packs/{id}",
  request: { params: idParams, body: body(packPatchSchema) },
  responses: {
    200: pack("Pack modifié"),
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    409: nameTaken,
    422: empty,
  },
});

export const setPackSoundsRoute = createRoute({
  ...admin,
  method: "put",
  path: "/admin/packs/{id}/sounds",
  request: { params: idParams, body: body(packSoundsSchema) },
  responses: {
    200: pack("Sons du pack remplacés, dans l'ordre donné"),
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    422: { description: "`UNKNOWN_SOUNDS` ou `PACK_EMPTY`", content: errorContent },
  },
});

export const deletePackRoute = createRoute({
  ...admin,
  method: "delete",
  path: "/admin/packs/{id}",
  request: { params: idParams },
  responses: {
    204: { description: "Pack supprimé, ses sons restent" },
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
  },
});

export const publicPacksRoute = createRoute({
  method: "get",
  path: "/packs",
  responses: {
    200: {
      description: "Packs publiés, par nom, avec leur nombre de sons actifs",
      content: jsonContent(z.object({ packs: z.array(publicPackSchema) })),
    },
  },
});

export const setPackCoverRoute = createRoute({
  ...admin,
  method: "put",
  path: "/admin/packs/{id}/cover",
  request: { params: idParams, body: imageUploadBody },
  responses: {
    200: pack("Visuel recadré au carré, redimensionné en 512 px et converti en WebP"),
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
    413: { description: "`COVER_TOO_LARGE` : plus de 2 Mio", content: errorContent },
    ...imageUploadErrors,
  },
});

export const deletePackCoverRoute = createRoute({
  ...admin,
  method: "delete",
  path: "/admin/packs/{id}/cover",
  request: { params: idParams },
  responses: {
    200: pack("Visuel retiré"),
    400: invalidRequest,
    ...adminAuthResponses,
    404: notFound,
  },
});

export const packCoverRoute = createRoute({
  method: "get",
  path: "/pack-covers/{file}",
  request: { params: webpFileParams },
  responses: {
    200: { description: "Visuel de pack WebP 512 x 512", content: webpContent },
    400: invalidRequest,
    404: { description: "`COVER_NOT_FOUND`", content: errorContent },
  },
});
