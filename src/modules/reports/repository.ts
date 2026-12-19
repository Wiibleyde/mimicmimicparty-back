import type { PrismaClient } from "../../generated/prisma/client";
import { type Page, skipTake } from "../../lib/pagination";
import type { NewReport, Report, ReportFilters, ReportHandling, ReportTargetKey } from "./types";

export interface ReportRepository {
  create(report: NewReport): Promise<Report>;
  list(filters: ReportFilters): Promise<Page<Report>>;
  findById(id: string): Promise<Report | null>;
  hasOpen(target: ReportTargetKey): Promise<boolean>;
  /** N'écrit que si le signalement est encore à traiter : réserve son traitement. */
  handle(id: string, handling: ReportHandling, staleBefore: Date): Promise<Report | null>;
  update(id: string, fields: Partial<ReportHandling> & { audioKey?: null }): Promise<Report>;
}

export function createPrismaReportRepository(prisma: PrismaClient): ReportRepository {
  return {
    create(report) {
      return prisma.report.create({ data: report });
    },
    async list({ status, ...page }) {
      const where = status ? { status } : {};
      const [items, total] = await prisma.$transaction([
        prisma.report.findMany({ where, orderBy: { createdAt: "asc" }, ...skipTake(page) }),
        prisma.report.count({ where }),
      ]);
      return { items, total };
    },
    findById(id) {
      return prisma.report.findUnique({ where: { id } });
    },
    async hasOpen(target) {
      return (await prisma.report.count({ where: { ...target, status: "OPEN" } })) > 0;
    },
    update(id, fields) {
      return prisma.report.update({ where: { id }, data: fields });
    },
    async handle(id, handling, staleBefore) {
      const { count } = await prisma.report.updateMany({
        where: {
          id,
          OR: [{ status: "OPEN" }, { resolution: null, handledAt: { lt: staleBefore } }],
        },
        data: handling,
      });
      return count === 0 ? null : prisma.report.findUnique({ where: { id } });
    },
  };
}
