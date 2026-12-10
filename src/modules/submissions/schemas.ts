import { z } from "@hono/zod-openapi";
import { moderationTextSchema } from "../moderation/schemas";
import { aliasesSchema, categorySchema, nameSchema } from "../sounds/schemas";
import { SUBMISSION_STATUSES } from "./types";

export const submissionSchema = z
  .object({
    id: z.uuid(),
    authorId: z.uuid(),
    name: z.string(),
    category: z.string().nullable(),
    source: z.string().nullable().openapi({ description: "Lien d'origine fourni par l'auteur" }),
    status: z.enum(SUBMISSION_STATUSES),
    reviewerId: z.uuid().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    reviewComment: z.string().nullable(),
    soundId: z.uuid().nullable().openapi({ description: "Son créé à l'acceptation" }),
    createdAt: z.iso.datetime(),
    audioUrl: z.string().openapi({ description: "Fichier envoyé, à écouter avant de trancher" }),
  })
  .openapi("SoundSubmission");

export const acceptSchema = z
  .object({
    name: nameSchema.optional(),
    category: categorySchema.nullable().optional(),
    aliases: aliasesSchema.optional(),
  })
  .openapi("AcceptSubmission");

export const declineSchema = z
  .object({
    status: z.enum(["REJECTED", "NEEDS_CHANGES"]),
    comment: moderationTextSchema.openapi({
      description: "Motif du refus ou modification demandée",
    }),
  })
  .openapi("DeclineSubmission");
