import { bodyLimit } from "hono/body-limit";
import { errorBody } from "../../http/errors";
import { imageErrors, webpResponse } from "../../http/images";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { toAccountView } from "../auth/account-view";
import { currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import {
  avatarRoute,
  deleteAvatarRoute,
  updateProfileRoute,
  uploadAvatarRoute,
} from "./route-definitions";
import { type ProfileService, profileService } from "./service";

export function createProfileRoutes({
  profile,
  accounts,
}: {
  profile: ProfileService;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  const session = [loadAccount(accounts), requireAccount] as const;
  router.use("/me", rateLimit(limits.profileRate), ...session);
  router.use(
    "/me/avatar",
    rateLimit(limits.profileRate),
    ...session,
    bodyLimit({
      maxSize: limits.avatarMaxBytes,
      onError: (c) => c.json(errorBody("AVATAR_TOO_LARGE", "L'image dépasse 2 Mio"), 413),
    }),
  );

  return router
    .openapi(updateProfileRoute, async (c) => {
      const result = await profile.updatePseudo(currentAccount(c), c.req.valid("json").pseudo);
      if (!result.ok) return c.json(errorBody(result.code, "Ce pseudo est déjà pris"), 409);
      return c.json(toAccountView(result.account), 200);
    })
    .openapi(uploadAvatarRoute, async (c) => {
      const result = await profile.setAvatar(currentAccount(c), await c.req.arrayBuffer());
      if (!result.ok) {
        const { status, message } = imageErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(toAccountView(result.account), 200);
    })
    .openapi(deleteAvatarRoute, async (c) => {
      return c.json(toAccountView(await profile.removeAvatar(currentAccount(c))), 200);
    })
    .openapi(avatarRoute, async (c) => {
      const file = await profile.readAvatar(c.req.valid("param").file);
      if (!file) return c.json(errorBody("AVATAR_NOT_FOUND", "Aucun avatar à cette adresse"), 404);
      return webpResponse(file);
    });
}

export const profileRoutes = createProfileRoutes({
  profile: profileService,
  accounts: accountService,
});
