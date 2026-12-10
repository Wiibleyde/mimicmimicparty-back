import { errorBody } from "../../http/errors";
import { createRouter } from "../../http/router";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import {
  createPackRoute,
  deletePackRoute,
  getPackRoute,
  listPacksRoute,
  publicPacksRoute,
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

const toBody = ({ createdAt, updatedAt, ...pack }: Pack) => ({
  ...pack,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

const notFound = errorBody("PACK_NOT_FOUND", packErrors.PACK_NOT_FOUND.message);

export function createPackRoutes({ packs, auth }: { packs: PackService; auth: AdminAuthOptions }) {
  const router = createRouter();
  router.use("/admin/packs/*", ...adminAuth("packs", auth));

  return router
    .openapi(publicPacksRoute, async (c) => {
      const published = await packs.listPublished();
      return c.json(
        {
          packs: published.map(({ id, name, accessType, activeSoundCount }) => ({
            id,
            name,
            accessType,
            soundCount: activeSoundCount,
          })),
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
    .openapi(deletePackRoute, async (c) => {
      const removed = await packs.remove(adminActor(c), c.req.valid("param").id);
      return removed ? c.body(null, 204) : c.json(notFound, 404);
    });
}

export const packRoutes = createPackRoutes({ packs: packService, auth: adminAuthOptions });
