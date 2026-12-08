import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import {
  acceptRequestRoute,
  blockRoute,
  declineRequestRoute,
  listFriendsRoute,
  removeFriendRoute,
  sendRequestRoute,
  unblockRoute,
} from "./route-definitions";
import { type FriendService, friendService } from "./service";

const errors = {
  USER_NOT_FOUND: { status: 404, message: "Aucun joueur ne correspond" },
  CANNOT_FRIEND_SELF: { status: 400, message: "Impossible de s'ajouter soi-même" },
  CANNOT_BLOCK_SELF: { status: 400, message: "Impossible de se bloquer soi-même" },
  USER_BLOCKED: { status: 409, message: "Débloque ce joueur avant de l'ajouter" },
  ALREADY_FRIENDS: { status: 409, message: "Vous êtes déjà amis" },
  REQUEST_ALREADY_SENT: { status: 409, message: "Demande déjà envoyée" },
  REQUEST_NOT_FOUND: { status: 404, message: "Aucune demande en attente avec ce joueur" },
  FRIEND_NOT_FOUND: { status: 404, message: "Ce joueur n'est pas dans tes amis" },
} as const;

export function createFriendRoutes({
  friends,
  accounts,
}: {
  friends: FriendService;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  const session = [loadAccount(accounts), requireAccount] as const;
  for (const path of ["/friends/*", "/blocks/*"]) router.use(path, ...session);
  router.post("/friends/*", rateLimit(limits.friendsRate));
  router.post("/blocks/*", rateLimit(limits.friendsRate));

  const fail = (code: keyof typeof errors) => errorBody(code, errors[code].message);

  return router
    .openapi(listFriendsRoute, async (c) => c.json(await friends.list(currentAccount(c).id), 200))
    .openapi(sendRequestRoute, async (c) => {
      const result = await friends.request(currentAccount(c).id, c.req.valid("json").pseudo);
      if (result.ok) return c.body(null, 204);
      return c.json(fail(result.code), errors[result.code].status);
    })
    .openapi(acceptRequestRoute, async (c) => {
      const result = await friends.accept(currentAccount(c).id, c.req.valid("param").userId);
      return result.ok ? c.body(null, 204) : c.json(fail(result.code), 404);
    })
    .openapi(declineRequestRoute, async (c) => {
      const result = await friends.decline(currentAccount(c).id, c.req.valid("param").userId);
      return result.ok ? c.body(null, 204) : c.json(fail(result.code), 404);
    })
    .openapi(removeFriendRoute, async (c) => {
      const result = await friends.remove(currentAccount(c).id, c.req.valid("param").userId);
      return result.ok ? c.body(null, 204) : c.json(fail(result.code), 404);
    })
    .openapi(blockRoute, async (c) => {
      const result = await friends.block(currentAccount(c).id, c.req.valid("param").userId);
      if (result.ok) return c.body(null, 204);
      return c.json(fail(result.code), errors[result.code].status);
    })
    .openapi(unblockRoute, async (c) => {
      await friends.unblock(currentAccount(c).id, c.req.valid("param").userId);
      return c.body(null, 204);
    });
}

export const friendRoutes = createFriendRoutes({
  friends: friendService,
  accounts: accountService,
});
