import { prisma } from "../../infra/prisma";
import type { PageQuery } from "../../lib/pagination";
import type { AdminActor } from "../admin/admin-auth";
import { outranks } from "../admin/permissions";
import { type AuditLog, auditLog } from "../audit/service";
import { type ModerationEvents, moderationEvents } from "./events";
import { createPrismaModerationRepository, type ModerationRepository } from "./repository";
import type { LiftResult, SanctionError, SanctionInput, SanctionResult } from "./types";

const HOUR_MS = 60 * 60 * 1000;
const USER_TARGET = "user";

export type ModerationService = ReturnType<typeof createModerationService>;

export function createModerationService({
  repository,
  audit,
  events,
  now = () => new Date(),
}: {
  repository: ModerationRepository;
  audit: AuditLog;
  events: ModerationEvents;
  now?: () => Date;
}) {
  async function checkTarget(actor: AdminActor, userId: string): Promise<SanctionError | null> {
    const target = await repository.findUser(userId);
    if (!target) return "USER_NOT_FOUND";
    if (actor.userId === userId) return "CANNOT_SANCTION_SELF";
    if (!outranks(actor.role, target.role)) return "INSUFFICIENT_RANK";
    return null;
  }

  return {
    searchUsers(query: string | undefined, page: PageQuery) {
      return repository.searchUsers(query, page);
    },

    async userDetails(id: string) {
      const user = await repository.findUser(id);
      return user && { ...user, sanctions: await repository.listSanctions(id) };
    },

    async sanction(
      actor: AdminActor,
      userId: string,
      input: SanctionInput,
    ): Promise<SanctionResult> {
      const denied = await checkTarget(actor, userId);
      if (denied) return { ok: false, code: denied };
      const at = now();
      const expiresAt =
        input.type !== "WARNING" && input.durationHours
          ? new Date(at.getTime() + input.durationHours * HOUR_MS)
          : null;
      const sanction = await repository.applySanction(
        { userId, authorId: actor.userId, type: input.type, reason: input.reason, expiresAt },
        at,
      );
      await audit.record(
        actor,
        "sanction.create",
        { type: USER_TARGET, id: userId },
        { sanctionId: sanction.id, sanctionType: sanction.type, reason: sanction.reason },
      );
      events.sanctioned(sanction);
      return { ok: true, sanction };
    },

    async liftRestrictions(actor: AdminActor, userId: string): Promise<LiftResult> {
      const denied = await checkTarget(actor, userId);
      if (denied) return { ok: false, code: denied };
      if (!(await repository.liftRestrictions(userId)))
        return { ok: false, code: "USER_NOT_FOUND" };
      await audit.record(actor, "sanction.lift", { type: USER_TARGET, id: userId });
      return { ok: true };
    },

    async isMuted(userId: string): Promise<boolean> {
      const until = await repository.mutedUntil(userId);
      return until !== null && until > now();
    },
  };
}

export const moderationService = createModerationService({
  repository: createPrismaModerationRepository(prisma),
  audit: auditLog,
  events: moderationEvents,
});
