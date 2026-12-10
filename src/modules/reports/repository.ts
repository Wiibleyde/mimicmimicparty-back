import type { PrismaClient } from "../../generated/prisma/client";
import { type Page, skipTake } from "../../lib/pagination";
import type { NewReport, Report, ReportFilters, ReportHandling } from "./types";

export interface ReportRepository {
  create(report: NewReport): Promise<Report>;
  list(filters: ReportFilters): Promise<Page<Report>>;
  findById(id: string): Promise<Report | null>;
  /** N'écrit que si le signalement est encore ouvert. */
  handle(id: string, handling: ReportHandling): Promise<Report | null>;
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
    async handle(id, handling) {
      const { count } = await prisma.report.updateMany({
        where: { id, status: "OPEN" },
        data: handling,
      });
      return count === 0 ? null : prisma.report.findUnique({ where: { id } });
    },
  };
}
