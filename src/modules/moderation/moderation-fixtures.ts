import { adminSetup } from "../admin/admin-fixtures";
import { createModerationEvents } from "./events";
import { createMemoryModerationRepository } from "./memory-repository";
import { createModerationRoutes } from "./routes";
import { createModerationService } from "./service";
import type { Sanction } from "./types";

export const NOW = new Date("2026-12-10T10:00:00Z");

export async function moderationSetup() {
  const setup = await adminSetup();
  const repository = createMemoryModerationRepository();
  repository.saveUser({ id: setup.admin.id, pseudo: "Admin", role: "ADMIN" });
  repository.saveUser({ id: setup.moderator.id, pseudo: "Modo", role: "MODERATOR" });
  repository.saveUser({ id: setup.player.id, pseudo: "Joueur", reportsReceived: 2 });
  const events = createModerationEvents();
  const sanctioned: Sanction[] = [];
  events.onSanctioned((sanction) => sanctioned.push(sanction));
  const moderation = createModerationService({
    repository,
    audit: setup.audit,
    events,
    now: () => NOW,
  });
  const router = createModerationRoutes({ moderation, auth: setup.auth });
  return { ...setup, repository, moderation, router, sanctioned };
}

export const postJson = (headers: Record<string, string>, body: unknown) => ({
  method: "POST",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
