import type { Account } from "./types";

export const avatarUrl = (avatarKey: string | null) => (avatarKey ? `/${avatarKey}` : null);

export function toAccountView({ id, email, pseudo, avatarKey, role }: Account) {
  return { id, email, pseudo, avatarUrl: avatarUrl(avatarKey), role };
}
