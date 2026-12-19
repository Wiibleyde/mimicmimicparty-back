import { createRoute, z } from "@hono/zod-openapi";
import { invalidRequest } from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { limits } from "../../lib/limits";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";

const auditEntrySchema = z
  .object({
    id: z.uuid(),
    actorId: z
      .uuid()
      .nullable()
      .openapi({ description: "`null` : action faite par un script ou par un hôte sans compte" }),
    action: z.string().openapi({ example: "sanction.create" }),
    targetType: z.string().openapi({ example: "user" }),
    targetId: z.string(),
    details: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
  })
  .openapi("AuditEntry");

export const listAuditRoute = createRoute({
  method: "get",
  path: "/admin/audit",
  security: adminSecurity,
  request: {
    query: pageQuerySchema.extend({
      actorId: z.uuid().optional(),
      action: z.string().max(limits.adminSearchMaxLength).optional(),
      targetType: z.string().max(limits.adminSearchMaxLength).optional(),
      targetId: z.string().max(limits.adminSearchMaxLength).optional(),
    }),
  },
  responses: {
    200: {
      description: "Journal des actions d'administration, de la plus récente à la plus ancienne",
      content: { "application/json": { schema: pageSchema(auditEntrySchema) } },
    },
    400: invalidRequest,
    ...adminAuthResponses,
  },
});
