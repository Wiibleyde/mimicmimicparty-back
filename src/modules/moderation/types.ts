import type { Role } from "../auth/types";

export const SANCTION_TYPES = ["WARNING", "MUTE", "BAN"] as const;
type SanctionType = (typeof SANCTION_TYPES)[number];

export type Sanction = {
  id: string;
  userId: string;
  authorId: string | null;
  type: SanctionType;
  reason: string;
  expiresAt: Date | null;
  createdAt: Date;
};

export type NewSanction = Omit<Sanction, "id" | "createdAt">;

export type UserSummary = {
  id: string;
  email: string;
  pseudo: string;
  role: Role;
  createdAt: Date;
  bannedAt: Date | null;
  bannedUntil: Date | null;
  mutedUntil: Date | null;
};

export type UserRecord = UserSummary & { reportsReceived: number };

export type SanctionInput = { type: SanctionType; reason: string; durationHours?: number };

export type SanctionError = "USER_NOT_FOUND" | "CANNOT_SANCTION_SELF" | "INSUFFICIENT_RANK";

export type SanctionResult = { ok: true; sanction: Sanction } | { ok: false; code: SanctionError };

export type LiftResult = { ok: true } | { ok: false; code: SanctionError };
