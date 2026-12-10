import { createRoute, z } from "@hono/zod-openapi";
import { errorContent } from "../../http/openapi";
import { pageQuerySchema, pageSchema } from "../../http/pagination";
import { adminAuthResponses, adminSecurity } from "../admin/route-definitions";

const auditEntrySchema = z
  .object({
    id: z.uuid(),
    actorId: z.uuid().nullable().openapi({ description: "`null` : action faite par un script" }),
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
      action: z.string().max(60).optional(),
      targetType: z.string().max(30).optional(),
      targetId: z.string().max(60).optional(),
    }),
  },
  responses: {
    200: {
      description: "Journal des actions d'administration, de la plus récente à la plus ancienne",
      content: { "application/json": { schema: pageSchema(auditEntrySchema) } },
    },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...adminAuthResponses,
  },
});
