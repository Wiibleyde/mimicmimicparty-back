import { paginate } from "../../lib/pagination";
import type { ModerationRepository } from "./repository";
import type { Sanction, UserRecord } from "./types";

export function createMemoryModerationRepository(): ModerationRepository & {
  saveUser(user: Partial<UserRecord> & Pick<UserRecord, "id" | "pseudo">): void;
  sanctions: Sanction[];
} {
  const users = new Map<string, UserRecord>();
  const sanctions: Sanction[] = [];
  return {
    sanctions,
    saveUser(user) {
      users.set(user.id, {
        email: `${user.pseudo.toLowerCase()}@example.test`,
        role: "PLAYER",
        createdAt: new Date(),
        bannedAt: null,
        bannedUntil: null,
        mutedUntil: null,
        reportsReceived: 0,
        ...user,
      });
    },
    async searchUsers(query, page) {
      const needle = query?.toLowerCase() ?? "";
      const matching = [...users.values()]
        .filter((u) => u.id === query || `${u.pseudo} ${u.email}`.toLowerCase().includes(needle))
        .map(({ reportsReceived, ...summary }) => summary);
      return paginate(matching, page);
    },
    async findUser(id) {
      const user = users.get(id);
      return user ? { ...user } : null;
    },
    async listSanctions(userId) {
      return sanctions.filter((sanction) => sanction.userId === userId);
    },
    async applySanction(input, now) {
      const sanction = { ...input, id: crypto.randomUUID(), createdAt: now };
      sanctions.unshift(sanction);
      const user = users.get(input.userId);
      if (user && input.type === "BAN") {
        user.bannedAt = now;
        user.bannedUntil = input.expiresAt;
      }
      if (user && input.type === "MUTE") user.mutedUntil = input.expiresAt;
      return sanction;
    },
    async liftRestrictions(userId) {
      const user = users.get(userId);
      if (!user) return false;
      Object.assign(user, { bannedAt: null, bannedUntil: null, mutedUntil: null });
      return true;
    },
    async mutedUntil(userId) {
      return users.get(userId)?.mutedUntil ?? null;
    },
  };
}
