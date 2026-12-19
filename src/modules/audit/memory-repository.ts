import { paginate } from "../../lib/pagination";
import type { AuditRepository } from "./repository";
import type { AuditEntry } from "./types";

export function createMemoryAuditRepository(): AuditRepository & { entries: AuditEntry[] } {
  const entries: AuditEntry[] = [];
  return {
    entries,
    async create(entry) {
      entries.unshift({ ...entry, id: crypto.randomUUID(), createdAt: new Date() });
    },
    async list({ page, pageSize, ...filters }) {
      const matching = entries.filter((entry) =>
        Object.entries(filters).every(
          ([field, value]) => value === undefined || entry[field as keyof AuditEntry] === value,
        ),
      );
      return paginate(matching, { page, pageSize });
    },
  };
}
