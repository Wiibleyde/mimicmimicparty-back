import { bodyLimit } from "hono/body-limit";
import { errorBody } from "../../http/errors";
import { imageErrors, webpResponse } from "../../http/images";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import { playbackPath } from "../sounds/service";
import {
  createPackRoute,
  deletePackCoverRoute,
  deletePackRoute,
  getPackRoute,
  listPacksRoute,
  packCoverRoute,
  publicPacksRoute,
  setPackCoverRoute,
  setPackSoundsRoute,
  updatePackRoute,
} from "./route-definitions";
import { type PackService, packService } from "./service";
import type { Pack, PackError } from "./types";

const packErrors = {
  PACK_NOT_FOUND: { status: 404, message: "Aucun pack ne correspond à cet id" },
  PACK_NAME_TAKEN: { status: 409, message: "Un pack porte déjà ce nom" },
  PACK_EMPTY: { status: 422, message: "Un pack publié doit contenir au moins un son actif" },
  UNKNOWN_SOUNDS: { status: 422, message: "Certains sons n'existent pas" },
} as const satisfies Record<PackError, { status: number; message: string }>;

const coverUrl = (coverKey: string | null) => coverKey && `/${coverKey}`;

const toBody = ({
  id,
  name,
  accessType,
  published,
  soundIds,
  activeSoundCount,
  coverKey,
  createdAt,
  updatedAt,
}: Pack) => ({
  id,
  name,
  accessType,
  published,
  soundIds,
  activeSoundCount,
  coverUrl: coverUrl(coverKey),
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

const notFound = errorBody("PACK_NOT_FOUND", packErrors.PACK_NOT_FOUND.message);

export function createPackRoutes({ packs, auth }: { packs: PackService; auth: AdminAuthOptions }) {
  const router = createRouter();
  router.use("/admin/packs/*", ...adminAuth("packs", auth));
  router.on(
    "PUT",
    "/admin/packs/:id/cover",
    bodyLimit({
      maxSize: limits.packCoverMaxBytes,
      onError: (c) => c.json(errorBody("COVER_TOO_LARGE", "L'image dépasse 2 Mio"), 413),
    }),
  );

  return router
    .openapi(publicPacksRoute, async (c) => {
      const published = await packs.listPublished();
      return c.json(
        {
          packs: published.map(
            ({ id, name, accessType, activeSoundCount, coverKey, previewSoundId }) => ({
              id,
              name,
              accessType,
              soundCount: activeSoundCount,
              coverUrl: coverUrl(coverKey),
              previewUrl: playbackPath(previewSoundId),
            }),
          ),
        },
        200,
      );
    })
    .openapi(listPacksRoute, async (c) => c.json({ packs: (await packs.list()).map(toBody) }, 200))
    .openapi(createPackRoute, async (c) => {
      const result = await packs.create(adminActor(c), c.req.valid("json"));
      if (result.ok) return c.json(toBody(result.pack), 201);
      return c.json(errorBody(result.code, packErrors.PACK_NAME_TAKEN.message), 409);
    })
    .openapi(getPackRoute, async (c) => {
      const result = await packs.get(c.req.valid("param").id);
      return result.ok ? c.json(toBody(result.pack), 200) : c.json(notFound, 404);
    })
    .openapi(updatePackRoute, async (c) => {
      const result = await packs.update(
        adminActor(c),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (result.ok) return c.json(toBody(result.pack), 200);
      const { status, message } = packErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(setPackSoundsRoute, async (c) => {
      const { soundIds } = c.req.valid("json");
      const result = await packs.setSounds(adminActor(c), c.req.valid("param").id, soundIds);
      if (!result.ok) {
        const { status, message } = packErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(toBody(result.pack), 200);
    })
    .openapi(setPackCoverRoute, async (c) => {
      const id = c.req.valid("param").id;
      const result = await packs.setCover(adminActor(c), id, await c.req.arrayBuffer());
      if (result.ok) return c.json(toBody(result.pack), 200);
      if (result.code === "PACK_NOT_FOUND") return c.json(notFound, 404);
      const { status, message } = imageErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(deletePackCoverRoute, async (c) => {
      const result = await packs.removeCover(adminActor(c), c.req.valid("param").id);
      return result.ok ? c.json(toBody(result.pack), 200) : c.json(notFound, 404);
    })
    .openapi(packCoverRoute, async (c) => {
      const file = await packs.readCover(c.req.valid("param").file);
      if (!file) return c.json(errorBody("COVER_NOT_FOUND", "Aucun visuel à cette adresse"), 404);
      return webpResponse(file);
    })
    .openapi(deletePackRoute, async (c) => {
      const removed = await packs.remove(adminActor(c), c.req.valid("param").id);
      return removed ? c.body(null, 204) : c.json(notFound, 404);
    });
}

export const packRoutes = createPackRoutes({ packs: packService, auth: adminAuthOptions });
