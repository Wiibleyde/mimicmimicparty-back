import { prisma } from "../../infra/prisma";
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
      await repository.create({
        actorId: actor.userId,
        action,
        targetType: target.type,
        targetId: target.id,
        details,
      });
      logger.info({ actorId: actor.userId, action, target }, "Admin action");
    },

    list(filters: AuditFilters) {
      return repository.list(filters);
    },
  };
}

export const auditLog = createAuditLog(createPrismaAuditRepository(prisma));
