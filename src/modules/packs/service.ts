import { prisma } from "../../infra/prisma";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditLog, auditLog } from "../audit/service";
import { createPrismaPackRepository, type PackRepository } from "./repository";
import type { NewPack, PackError, PackPatch, PackResult } from "./types";

export type PackService = ReturnType<typeof createPackService>;

const packTarget = (id: string) => ({ type: "pack", id });

export function createPackService({
  repository,
  audit,
}: {
  repository: PackRepository;
  audit: AuditLog;
}) {
  return {
    list() {
      return repository.list();
    },

    async listPublished() {
      const published = await repository.list({ published: true });
      return published.filter((pack) => pack.activeSoundCount > 0);
    },

    async get(id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      const pack = await repository.findById(id);
      return pack ? { ok: true, pack } : { ok: false, code: "PACK_NOT_FOUND" };
    },

    async create(actor: AdminActor, input: NewPack): Promise<PackResult<"PACK_NAME_TAKEN">> {
      const pack = await repository.create(input);
      if (pack === "CONFLICT") return { ok: false, code: "PACK_NAME_TAKEN" };
      await audit.record(actor, "pack.create", packTarget(pack.id), { ...input });
      return { ok: true, pack };
    },

    async update(
      actor: AdminActor,
      id: string,
      patch: PackPatch,
    ): Promise<PackResult<Exclude<PackError, "UNKNOWN_SOUNDS">>> {
      const current = await repository.findById(id);
      if (!current) return { ok: false, code: "PACK_NOT_FOUND" };
      if (patch.published && current.activeSoundCount === 0)
        return { ok: false, code: "PACK_EMPTY" };
      const pack = await repository.update(id, patch);
      if (pack === "CONFLICT") return { ok: false, code: "PACK_NAME_TAKEN" };
      if (!pack) return { ok: false, code: "PACK_NOT_FOUND" };
      await audit.record(actor, "pack.update", packTarget(id), { ...patch });
      return { ok: true, pack };
    },

    async setSounds(
      actor: AdminActor,
      id: string,
      soundIds: string[],
    ): Promise<PackResult<Exclude<PackError, "PACK_NAME_TAKEN">>> {
      const current = await repository.findById(id);
      if (!current) return { ok: false, code: "PACK_NOT_FOUND" };
      const existing = await repository.existingSoundIds(soundIds);
      if (soundIds.some((soundId) => !existing.has(soundId)))
        return { ok: false, code: "UNKNOWN_SOUNDS" };
      if (current.published && (await repository.countActive(soundIds)) === 0) {
        return { ok: false, code: "PACK_EMPTY" };
      }
      const pack = await repository.setSounds(id, soundIds);
      if (!pack) return { ok: false, code: "PACK_NOT_FOUND" };
      await audit.record(actor, "pack.sounds", packTarget(id), { soundIds });
      return { ok: true, pack };
    },

    async remove(actor: AdminActor, id: string): Promise<boolean> {
      if (!(await repository.delete(id))) return false;
      await audit.record(actor, "pack.delete", packTarget(id));
      return true;
    },
  };
}

export const packService = createPackService({
  repository: createPrismaPackRepository(prisma),
  audit: auditLog,
});
