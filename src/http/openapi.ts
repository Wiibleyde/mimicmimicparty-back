import { z } from "@hono/zod-openapi";
import { errorResponseSchema } from "./errors";

export const errorContent = { "application/json": { schema: errorResponseSchema } };

export const binarySchema = z.string().openapi({ type: "string", format: "binary" });

export const rangeHeaders = z.object({
  range: z.string().optional().openapi({ description: "Une seule plage", example: "bytes=0-1023" }),
});

export const roomCodeSchema = z
  .string()
  .regex(/^\d{5}$/)
  .openapi({ example: "12345" });
