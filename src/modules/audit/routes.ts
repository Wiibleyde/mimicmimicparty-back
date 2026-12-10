import { pageBody } from "../../http/pagination";
import { createRouter } from "../../http/router";
import { type AdminAuthOptions, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import { listAuditRoute } from "./route-definitions";
import { type AuditLog, auditLog } from "./service";
import type { AuditEntry } from "./types";

const toBody = ({ createdAt, ...entry }: AuditEntry) => ({
  ...entry,
  createdAt: createdAt.toISOString(),
});

export function createAuditRoutes({ audit, auth }: { audit: AuditLog; auth: AdminAuthOptions }) {
  const router = createRouter();
  router.use("/admin/audit", ...adminAuth("audit", auth));

  return router.openapi(listAuditRoute, async (c) => {
    const { page, pageSize, ...filters } = c.req.valid("query");
    const entries = await audit.list({ page, pageSize, ...filters });
    return c.json(pageBody(entries, { page, pageSize }, toBody), 200);
  });
}

export const auditRoutes = createAuditRoutes({ audit: auditLog, auth: adminAuthOptions });
