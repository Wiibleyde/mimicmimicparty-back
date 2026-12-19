import type { Role } from "../auth/types";

export type Permission = "sounds" | "packs" | "moderation" | "audit";

const ROLES_BY_PERMISSION: Record<Permission, readonly Role[]> = {
  sounds: ["ADMIN"],
  packs: ["ADMIN"],
  moderation: ["MODERATOR", "ADMIN"],
  audit: ["ADMIN"],
};

const RANK: Record<Role, number> = { PLAYER: 0, MODERATOR: 1, ADMIN: 2 };

export const hasPermission = (role: Role, permission: Permission) =>
  ROLES_BY_PERMISSION[permission].includes(role);

export const outranks = (actor: Role, target: Role) => RANK[actor] > RANK[target];
