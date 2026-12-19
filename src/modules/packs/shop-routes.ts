import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { accountRateKey, currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { optionalPlaybackPath } from "../sounds/service";
import {
  listOwnedShopPacksRoute,
  listShopPacksRoute,
  obtainShopPackRoute,
} from "./shop-route-definitions";
import { type PackShopService, packShopService } from "./shop-service";
import type { ShopPack } from "./types";

const toBody = ({ id, name, activeSoundCount, coverKey, previewSoundId, owned }: ShopPack) => ({
  id,
  name,
  soundCount: activeSoundCount,
  coverUrl: coverKey && `/${coverKey}`,
  previewUrl: optionalPlaybackPath(previewSoundId),
  owned,
});

export function createPackShopRoutes({
  shop,
  accounts,
}: {
  shop: Pick<PackShopService, "list" | "listOwned" | "obtain">;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  router.use("/shop/*", loadAccount(accounts), rateLimit(limits.shopRate));
  router.use(
    "/me/shop/*",
    loadAccount(accounts),
    requireAccount,
    rateLimit(limits.shopRate, accountRateKey),
  );

  return router
    .openapi(listShopPacksRoute, async (c) => {
      const packs = await shop.list(c.get("account")?.id ?? null);
      return c.json({ packs: packs.map(toBody) }, 200);
    })
    .openapi(listOwnedShopPacksRoute, async (c) => {
      const packs = await shop.listOwned(currentAccount(c).id);
      return c.json({ packs: packs.map(toBody) }, 200);
    })
    .openapi(obtainShopPackRoute, async (c) => {
      const pack = await shop.obtain(currentAccount(c).id, c.req.valid("param").id);
      if (pack) return c.json(toBody(pack), 200);
      return c.json(errorBody("PACK_NOT_FOUND", "Aucun pack de la boutique ne correspond"), 404);
    });
}

export const packShopRoutes = createPackShopRoutes({
  shop: packShopService,
  accounts: accountService,
});
