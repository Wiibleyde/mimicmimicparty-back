import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { ROLES } from "../auth/types";
import { SANCTION_TYPES } from "./types";

export const moderationTextSchema = z.string().trim().min(1).max(limits.moderationTextMaxLength);

export const sanctionInputSchema = z
  .object({
    type: z.enum(SANCTION_TYPES),
    reason: moderationTextSchema,
    durationHours: z
      .number()
      .int()
      .min(1)
      .max(limits.sanctionMaxHours)
      .optional()
      .openapi({ description: "Absent pour un ban définitif ; obligatoire pour un mute" }),
  })
  .refine(({ type, durationHours }) => type !== "MUTE" || durationHours !== undefined, {
    message: "un mute a une durée",
    path: ["durationHours"],
  })
  .refine(({ type, durationHours }) => type !== "WARNING" || durationHours === undefined, {
    message: "un avertissement n'a pas de durée",
    path: ["durationHours"],
  })
  .openapi("SanctionInput");

export const sanctionSchema = z
  .object({
    id: z.uuid(),
    userId: z.uuid(),
    authorId: z.uuid().nullable(),
    type: z.enum(SANCTION_TYPES),
    reason: z.string(),
    expiresAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi("Sanction");

export const userSummarySchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    pseudo: z.string(),
    role: z.enum(ROLES),
    createdAt: z.iso.datetime(),
    bannedAt: z.iso.datetime().nullable(),
    bannedUntil: z.iso.datetime().nullable(),
    mutedUntil: z.iso.datetime().nullable(),
  })
  .openapi("AdminUser");

export const userDetailsSchema = userSummarySchema
  .extend({ reportsReceived: z.number().int(), sanctions: z.array(sanctionSchema) })
  .openapi("AdminUserDetails");
