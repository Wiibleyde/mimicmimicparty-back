import { prisma } from "../../infra/prisma";
import { errorReporter } from "../../infra/sentry";
import { logger } from "../../lib/logger";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditRepository, createPrismaAuditRepository } from "./repository";
import type { AuditFilters, AuditTarget } from "./types";

export type AuditLog = ReturnType<typeof createAuditLog>;

export function createAuditLog(repository: AuditRepository) {
  return {
    async record(
      actor: AdminActor,
      action: string,
      target: AuditTarget,
      details: Record<string, unknown> = {},
    ) {
      const entry = { actorId: actor.userId, action, target };
      logger.info(entry, "Admin action");
      try {
        await repository.create({
          actorId: actor.userId,
          action,
          targetType: target.type,
          targetId: target.id,
          details,
        });
      } catch (err) {
        // L'action est déjà faite : une erreur 500 pousserait le client à la rejouer.
        logger.error({ err, ...entry }, "Audit write failed");
        errorReporter.capture(err, { action });
      }
    },

    list(filters: AuditFilters) {
      return repository.list(filters);
    },
  };
}

export const auditLog = createAuditLog(createPrismaAuditRepository(prisma));
