export const ROLES = ["PLAYER", "MODERATOR", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export type Account = {
  id: string;
  email: string;
  pseudo: string;
  avatarKey: string | null;
  role: Role;
  bannedAt: Date | null;
  bannedUntil: Date | null;
};

export type Credentials = { email: string; password: string };

export type Registration = Credentials & { pseudo: string };

export type RegisterResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; code: "EMAIL_TAKEN" | "PSEUDO_TAKEN" };

export type LoginResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; code: "INVALID_CREDENTIALS" }
  | { ok: false; code: "ACCOUNT_BANNED"; until: Date | null };

export type Authentication = { account: Account; renewed: boolean };
