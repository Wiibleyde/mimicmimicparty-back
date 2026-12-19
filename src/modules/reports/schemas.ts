import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { sanctionInputSchema } from "../moderation/schemas";
import { REPORT_REASONS, REPORT_STATUSES } from "./types";

export const createReportSchema = z
  .object({
    target: z.discriminatedUnion("type", [
      z.object({
        type: z.literal("PLAYER"),
        playerId: z.uuid(),
        roundId: z.uuid().optional().openapi({
          description:
            "Round de l'imitation signalée : la prise est conservée si elle est encore en mémoire (phase `reveal`)",
        }),
        camera: z.boolean().optional().openapi({
          description:
            "Signale la caméra du joueur. `roundId` est alors ignoré, rien n'est conservé",
        }),
      }),
      z.object({ type: z.literal("SOUND"), soundId: z.uuid() }),
    ]),
    reason: z.enum(REPORT_REASONS),
    comment: z.string().trim().min(1).max(limits.moderationTextMaxLength).optional(),
  })
  .openapi("CreateReport");

export const reportSchema = z
  .object({
    id: z.uuid(),
    reporterId: z.uuid().nullable(),
    reporterNickname: z.string(),
    targetType: z.enum(["PLAYER", "SOUND"]),
    reportedUserId: z.uuid().nullable().openapi({ description: "`null` pour un invité" }),
    reportedNickname: z.string().nullable(),
    soundId: z.uuid().nullable(),
    roomCode: z.string(),
    roundId: z.string().nullable(),
    camera: z.boolean().openapi({ description: "Signalement de la caméra du joueur" }),
    reason: z.enum(REPORT_REASONS),
    comment: z.string().nullable(),
    status: z.enum(REPORT_STATUSES),
    handledById: z.uuid().nullable(),
    handledAt: z.iso.datetime().nullable(),
    resolution: z.string().nullable(),
    createdAt: z.iso.datetime(),
    audioUrl: z
      .string()
      .nullable()
      .openapi({ description: "Imitation conservée, s'il y en a une" }),
  })
  .openapi("Report");

export const resolveReportSchema = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("DISMISS") }),
    z.object({ action: z.literal("DELETE_CONTENT") }),
    z.object({ action: z.literal("SANCTION"), sanction: sanctionInputSchema }),
  ])
  .openapi("ResolveReport");
