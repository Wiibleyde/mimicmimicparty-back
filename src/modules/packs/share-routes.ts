import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { accountKey, previewUrl } from "./personal-routes";
import {
  joinSharedPackRoute,
  leaveSharedPackRoute,
  listSharedPacksRoute,
} from "./share-route-definitions";
import { type PackShareService, packShareService } from "./share-service";
import type { SharedPack } from "./types";

const toSharedBody = ({ id, name, owner, activeSoundCount, previewSoundId }: SharedPack) => ({
  id,
  name,
  owner,
  soundCount: activeSoundCount,
  previewUrl: previewUrl(previewSoundId),
});

export function createPackShareRoutes({
  shares,
  accounts,
}: {
  shares: Pick<PackShareService, "listShared" | "join" | "leave">;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  router.use("/me/shared-packs/*", loadAccount(accounts), requireAccount);
  router.post("/me/shared-packs", rateLimit(limits.packCodeRate, accountKey));
  router.delete("/me/shared-packs/:id", rateLimit(limits.personalPacksRate, accountKey));

  return router
    .openapi(listSharedPacksRoute, async (c) => {
      const packs = await shares.listShared(currentAccount(c).id);
      return c.json({ packs: packs.map(toSharedBody) }, 200);
    })
    .openapi(joinSharedPackRoute, async (c) => {
      const result = await shares.join(currentAccount(c).id, c.req.valid("json").code);
      if (result.ok) return c.json(toSharedBody(result.pack), 200);
      return c.json(errorBody(result.code, "Aucun pack ne correspond à ce code"), 404);
    })
    .openapi(leaveSharedPackRoute, async (c) => {
      const left = await shares.leave(currentAccount(c).id, c.req.valid("param").id);
      if (left) return c.body(null, 204);
      return c.json(errorBody("PACK_NOT_FOUND", "Tu n'as pas saisi le code de ce pack"), 404);
    });
}

export const packShareRoutes = createPackShareRoutes({
  shares: packShareService,
  accounts: accountService,
});
