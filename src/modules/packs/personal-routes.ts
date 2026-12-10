import type { Context } from "hono";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { playbackPath } from "../sounds/service";
import {
  createPersonalPackRoute,
  deletePersonalPackRoute,
  getPersonalPackRoute,
  listPersonalPacksRoute,
  setPersonalPackSoundsRoute,
  updatePersonalPackRoute,
} from "./personal-route-definitions";
import { type PersonalPackService, personalPackService } from "./personal-service";
import { createShareCodeRoute, revokeShareCodeRoute } from "./share-route-definitions";
import { type PackShareService, packShareService } from "./share-service";
import type { Pack, PersonalPackError } from "./types";

const personalPackErrors = {
  PACK_NOT_FOUND: { status: 404, message: "Aucun de tes packs ne correspond à cet id" },
  PACK_NAME_TAKEN: { status: 409, message: "Un de tes packs porte déjà ce nom" },
  TOO_MANY_PACKS: {
    status: 409,
    message: `Tu as déjà ${limits.personalPacksMax} packs, supprimes-en avant d'en créer`,
  },
  UNKNOWN_SOUNDS: {
    status: 422,
    message: "Certains sons n'existent pas ou ne sont pas à toi",
  },
} as const satisfies Record<PersonalPackError, { status: number; message: string }>;

const packNotFound = errorBody("PACK_NOT_FOUND", personalPackErrors.PACK_NOT_FOUND.message);

export const previewUrl = (soundId: string | null) => soundId && playbackPath(soundId);

const toPersonalBody = ({
  id,
  name,
  visibility,
  shareCode,
  soundIds,
  activeSoundCount,
  previewSoundId,
  createdAt,
  updatedAt,
}: Pack) => ({
  id,
  name,
  visibility,
  shareCode,
  soundIds,
  activeSoundCount,
  previewUrl: previewUrl(previewSoundId),
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

export const accountKey = (c: Context) => c.get("account")?.id;

export function createPersonalPackRoutes({
  packs,
  shares,
  accounts,
}: {
  packs: PersonalPackService;
  shares: Pick<PackShareService, "createCode" | "revokeCode">;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  router.use("/me/packs/*", loadAccount(accounts), requireAccount);
  router.on(
    ["POST", "PUT", "PATCH", "DELETE"],
    "/me/packs/*",
    rateLimit(limits.personalPacksRate, accountKey),
  );

  return router
    .openapi(listPersonalPacksRoute, async (c) => {
      const list = await packs.list(currentAccount(c).id);
      return c.json({ packs: list.map(toPersonalBody) }, 200);
    })
    .openapi(createPersonalPackRoute, async (c) => {
      const result = await packs.create(currentAccount(c).id, c.req.valid("json").name);
      if (result.ok) return c.json(toPersonalBody(result.pack), 201);
      const { status, message } = personalPackErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(getPersonalPackRoute, async (c) => {
      const result = await packs.get(currentAccount(c).id, c.req.valid("param").id);
      if (result.ok) return c.json(toPersonalBody(result.pack), 200);
      return c.json(packNotFound, 404);
    })
    .openapi(updatePersonalPackRoute, async (c) => {
      const { id } = c.req.valid("param");
      const result = await packs.update(currentAccount(c).id, id, c.req.valid("json"));
      if (result.ok) return c.json(toPersonalBody(result.pack), 200);
      const { status, message } = personalPackErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(setPersonalPackSoundsRoute, async (c) => {
      const { id } = c.req.valid("param");
      const { soundIds } = c.req.valid("json");
      const result = await packs.setSounds(currentAccount(c).id, id, soundIds);
      if (result.ok) return c.json(toPersonalBody(result.pack), 200);
      const { status, message } = personalPackErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(deletePersonalPackRoute, async (c) => {
      const removed = await packs.remove(currentAccount(c).id, c.req.valid("param").id);
      return removed ? c.body(null, 204) : c.json(packNotFound, 404);
    })
    .openapi(createShareCodeRoute, async (c) => {
      const result = await shares.createCode(currentAccount(c).id, c.req.valid("param").id);
      return result.ok ? c.json(toPersonalBody(result.pack), 200) : c.json(packNotFound, 404);
    })
    .openapi(revokeShareCodeRoute, async (c) => {
      const result = await shares.revokeCode(currentAccount(c).id, c.req.valid("param").id);
      return result.ok ? c.json(toPersonalBody(result.pack), 200) : c.json(packNotFound, 404);
    });
}

export const personalPackRoutes = createPersonalPackRoutes({
  packs: personalPackService,
  shares: packShareService,
  accounts: accountService,
});
