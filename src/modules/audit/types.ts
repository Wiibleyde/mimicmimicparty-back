import type { PageQuery } from "../../lib/pagination";

export type AuditTarget = { type: string; id: string };

export type AuditEntry = {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: Date;
};

export type NewAuditEntry = Omit<AuditEntry, "id" | "createdAt">;

export type AuditFilters = PageQuery & {
  actorId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
};
