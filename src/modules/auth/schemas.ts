import { z } from "@hono/zod-openapi";
import { limits } from "../../lib/limits";
import { ROLES } from "./types";

const PSEUDO_CHARACTERS = /^[\p{L}\p{N}_.\- ]+$/u;

export const pseudoSchema = z
  .string()
  .trim()
  .min(limits.pseudoMinLength)
  .max(limits.nicknameMaxLength)
  .regex(PSEUDO_CHARACTERS, "lettres, chiffres, espace, `_`, `.` et `-` uniquement")
  .openapi({ example: "Alice", description: "Unique entre les comptes, casse ignorée" });

const emailSchema = z
  .email()
  .max(limits.emailMaxLength)
  .transform((email) => email.toLowerCase())
  .openapi({ example: "alice@example.com" });

const passwordSchema = z
  .string()
  .min(limits.passwordMinLength)
  .max(limits.passwordMaxLength)
  .openapi({ example: "correct-horse-battery" });

export const credentialsSchema = z.object({ email: emailSchema, password: passwordSchema });

export const registrationSchema = credentialsSchema.extend({ pseudo: pseudoSchema });

export const accountViewSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    pseudo: z.string(),
    avatarUrl: z
      .string()
      .nullable()
      .openapi({ description: "Chemin de l'avatar sur cette API, `null` sans avatar" }),
    role: z.enum(ROLES),
  })
  .openapi("Account");
