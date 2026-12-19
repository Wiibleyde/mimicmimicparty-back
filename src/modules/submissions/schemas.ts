import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { moderationTextSchema } from "../moderation/schemas";
import { aliasesSchema, categorySchema, nameSchema, soundFileSchema } from "../sounds/schemas";
import { isAcceptableSource } from "./source-link";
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

export const submitSchema = z.object({
  file: soundFileSchema,
  name: nameSchema,
  category: categorySchema.optional(),
  source: z
    .string()
    .trim()
    .max(limits.submissionSourceMaxLength)
    .refine(isAcceptableSource, {
      message: "Un lien doit être en https et venir de YouTube ou de SoundCloud",
    })
    .optional()
    .openapi({
      description:
        "Origine du son en texte libre, ou lien https YouTube ou SoundCloud (jamais téléchargé), 300 caractères maximum",
    }),
});

export const mySubmissionSchema = submissionSchema
  .pick({
    id: true,
    name: true,
    category: true,
    source: true,
    status: true,
    reviewedAt: true,
    soundId: true,
    createdAt: true,
  })
  .extend({
    reviewComment: z
      .string()
      .nullable()
      .openapi({ description: "Motif du refus ou modification demandée" }),
  })
  .openapi("MySoundSubmission");
