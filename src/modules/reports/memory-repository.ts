import { paginate } from "../../lib/pagination";
import type { ReportRepository } from "./repository";
import { isHandleable, type Report } from "./types";

export function createMemoryReportRepository(): ReportRepository {
  const reports = new Map<string, Report>();
  return {
    async create(input) {
      const report: Report = {
        ...input,
        status: "OPEN",
        handledById: null,
        handledAt: null,
        resolution: null,
        createdAt: new Date(),
      };
      reports.set(report.id, report);
      return { ...report };
    },
    async list({ status, ...page }) {
      return paginate(
        [...reports.values()].filter((r) => !status || r.status === status),
        page,
      );
    },
    async findById(id) {
      const report = reports.get(id);
      return report ? { ...report } : null;
    },
    async hasOpen(target) {
      return [...reports.values()].some(
        (r) =>
          r.status === "OPEN" &&
          Object.entries(target).every(([key, value]) => r[key as keyof Report] === value),
      );
    },
    async update(id, fields) {
      const report = reports.get(id);
      if (!report) throw new Error(`Report ${id} not found`);
      Object.assign(report, fields);
      return { ...report };
    },
    async handle(id, handling, staleBefore) {
      const report = reports.get(id);
      if (!report || !isHandleable(report, staleBefore)) return null;
      Object.assign(report, handling);
      return { ...report };
    },
  };
}
