import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { inviteRoute } from "./route-definitions";
import { type InvitationService, invitationService } from "./service";
import type { InviteError } from "./types";

const errors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  NOT_IN_ROOM: { status: 403, message: "Tu n'es pas dans cette salle" },
  GAME_STARTED: { status: 409, message: "La partie a déjà commencé" },
  ROOM_FULL: { status: 409, message: "La salle est pleine" },
  ALREADY_IN_ROOM: { status: 409, message: "Ce joueur est déjà dans la salle" },
  FRIEND_NOT_FOUND: { status: 404, message: "Ce joueur n'est pas dans tes amis" },
  FRIEND_OFFLINE: { status: 409, message: "Ce joueur n'est pas en ligne" },
} as const satisfies Record<InviteError, { status: number; message: string }>;

export function createInvitationRoutes({
  invitations,
  accounts,
}: {
  invitations: InvitationService;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  router.use(
    "/rooms/:code/invitations",
    rateLimit(limits.invitationRate),
    loadAccount(accounts),
    requireAccount,
  );

  return router.openapi(inviteRoute, async (c) => {
    const { code } = c.req.valid("param");
    const result = await invitations.invite(currentAccount(c), code, c.req.valid("json").userId);
    if (!result.ok) {
      const { status, message } = errors[result.code];
      return c.json(errorBody(result.code, message), status);
    }
    const { id, expiresAt } = result.invitation;
    return c.json({ invitationId: id, expiresAt }, 201);
  });
}

export const invitationRoutes = createInvitationRoutes({
  invitations: invitationService,
  accounts: accountService,
});
