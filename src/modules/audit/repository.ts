import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { type Page, skipTake } from "../../lib/pagination";
import type { AuditEntry, AuditFilters, NewAuditEntry } from "./types";

export interface AuditRepository {
  create(entry: NewAuditEntry): Promise<void>;
  list(filters: AuditFilters): Promise<Page<AuditEntry>>;
}

const toEntry = ({
  details,
  ...entry
}: Omit<AuditEntry, "details"> & { details: Prisma.JsonValue }) => ({
  ...entry,
  details: (details ?? {}) as Record<string, unknown>,
});

export function createPrismaAuditRepository(prisma: PrismaClient): AuditRepository {
  return {
    async create({ details, ...entry }) {
      await prisma.auditLog.create({
        data: { ...entry, details: details as Prisma.InputJsonObject },
      });
    },
    async list({ page, pageSize, ...where }) {
      const [rows, total] = await prisma.$transaction([
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          ...skipTake({ page, pageSize }),
        }),
        prisma.auditLog.count({ where }),
      ]);
      return { items: rows.map(toEntry), total };
    },
  };
}
