import { errorBody } from "../../http/errors";
import { pageBody } from "../../http/pagination";
import { createRouter } from "../../http/router";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import {
  liftRestrictionsRoute,
  sanctionRoute,
  searchUsersRoute,
  userDetailsRoute,
} from "./route-definitions";
import { type ModerationService, moderationService } from "./service";
import type { Sanction, SanctionError, UserSummary } from "./types";

const iso = (date: Date | null) => date?.toISOString() ?? null;

const sanctionBody = ({ createdAt, expiresAt, ...sanction }: Sanction) => ({
  ...sanction,
  expiresAt: iso(expiresAt),
  createdAt: createdAt.toISOString(),
});

const userBody = <T extends UserSummary>({
  createdAt,
  bannedAt,
  bannedUntil,
  mutedUntil,
  ...user
}: T) => ({
  ...user,
  createdAt: createdAt.toISOString(),
  bannedAt: iso(bannedAt),
  bannedUntil: iso(bannedUntil),
  mutedUntil: iso(mutedUntil),
});

export const sanctionErrors = {
  USER_NOT_FOUND: { status: 404, message: "Aucun compte ne correspond à cet id" },
  CANNOT_SANCTION_SELF: { status: 403, message: "Impossible de se sanctionner soi-même" },
  INSUFFICIENT_RANK: { status: 403, message: "Ce compte a un rôle égal ou supérieur au tien" },
} as const satisfies Record<SanctionError, { status: number; message: string }>;

const userNotFound = errorBody("USER_NOT_FOUND", sanctionErrors.USER_NOT_FOUND.message);

export function createModerationRoutes({
  moderation,
  auth,
}: {
  moderation: ModerationService;
  auth: AdminAuthOptions;
}) {
  const router = createRouter();
  router.use("/admin/users/*", ...adminAuth("moderation", auth));

  return router
    .openapi(searchUsersRoute, async (c) => {
      const { query, page, pageSize } = c.req.valid("query");
      const users = await moderation.searchUsers(query || undefined, { page, pageSize });
      return c.json(pageBody(users, { page, pageSize }, userBody), 200);
    })
    .openapi(userDetailsRoute, async (c) => {
      const user = await moderation.userDetails(c.req.valid("param").id);
      if (!user) return c.json(userNotFound, 404);
      return c.json({ ...userBody(user), sanctions: user.sanctions.map(sanctionBody) }, 200);
    })
    .openapi(sanctionRoute, async (c) => {
      const result = await moderation.sanction(
        adminActor(c),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (!result.ok) {
        const { status, message } = sanctionErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(sanctionBody(result.sanction), 201);
    })
    .openapi(liftRestrictionsRoute, async (c) => {
      const result = await moderation.liftRestrictions(adminActor(c), c.req.valid("param").id);
      if (!result.ok) {
        const { status, message } = sanctionErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.body(null, 204);
    });
}

export const moderationRoutes = createModerationRoutes({
  moderation: moderationService,
  auth: adminAuthOptions,
});
