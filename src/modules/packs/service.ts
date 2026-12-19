import { ffmpegImage, type ImageProcessor } from "../../infra/image";
import { type ImageError, toSquareWebpUpload } from "../../infra/image-upload";
import { prisma } from "../../infra/prisma";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditLog, auditLog } from "../audit/service";
import { createPrismaPackRepository, type PackRepository } from "./repository";
import type { NewPack, PackError, PackPatch, PackResult } from "./types";

export type PackService = ReturnType<typeof createPackService>;

const COVER_PREFIX = "pack-covers/";

const packTarget = (id: string) => ({ type: "pack", id });

export function createPackService({
  repository,
  audit,
  storage,
  images,
  newId = () => crypto.randomUUID(),
}: {
  repository: PackRepository;
  audit: AuditLog;
  storage: Storage;
  images: ImageProcessor;
  newId?: () => string;
}) {
  const deleteCover = (key: string | null) =>
    key && storage.delete(key).catch((err) => logger.warn({ err, key }, "Pack cover not deleted"));

  const findOfficial = async (id: string) => {
    const pack = await repository.findById(id);
    return pack?.ownerId === null ? pack : null;
  };

  async function replaceCover(
    actor: AdminActor,
    id: string,
    coverKey: string | null,
  ): Promise<PackResult<"PACK_NOT_FOUND">> {
    const current = await findOfficial(id);
    const pack = current && (await repository.setCover(id, coverKey));
    if (!current || !pack) {
      await deleteCover(coverKey);
      return { ok: false, code: "PACK_NOT_FOUND" };
    }
    await deleteCover(current.coverKey);
    await audit.record(actor, "pack.cover", packTarget(id), { removed: coverKey === null });
    return { ok: true, pack };
  }

  return {
    list() {
      return repository.list({ ownerId: null });
    },

    async listPublished() {
      const published = await repository.list({ ownerId: null, published: true });
      return published.flatMap(({ previewSoundId, ...pack }) =>
        previewSoundId ? [{ ...pack, previewSoundId }] : [],
      );
    },

    async get(id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      const pack = await findOfficial(id);
      return pack ? { ok: true, pack } : { ok: false, code: "PACK_NOT_FOUND" };
    },

    async create(actor: AdminActor, input: NewPack): Promise<PackResult<"PACK_NAME_TAKEN">> {
      const pack = await repository.create({ ...input, ownerId: null });
      if (pack === "CONFLICT") return { ok: false, code: "PACK_NAME_TAKEN" };
      await audit.record(actor, "pack.create", packTarget(pack.id), { ...input });
      return { ok: true, pack };
    },

    async update(
      actor: AdminActor,
      id: string,
      patch: PackPatch,
    ): Promise<PackResult<Exclude<PackError, "UNKNOWN_SOUNDS">>> {
      const current = await findOfficial(id);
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
      const current = await findOfficial(id);
      if (!current) return { ok: false, code: "PACK_NOT_FOUND" };
      const existing = await repository.existingSoundIds(soundIds, null);
      if (soundIds.some((soundId) => !existing.has(soundId)))
        return { ok: false, code: "UNKNOWN_SOUNDS" };
      if (current.published && (await repository.countActive(soundIds)) === 0) {
        return { ok: false, code: "PACK_EMPTY" };
      }
      const pack = await repository.setSounds(id, soundIds);
      if (pack === "UNKNOWN_SOUNDS") return { ok: false, code: "UNKNOWN_SOUNDS" };
      if (!pack) return { ok: false, code: "PACK_NOT_FOUND" };
      await audit.record(actor, "pack.sounds", packTarget(id), { soundIds });
      return { ok: true, pack };
    },

    async setCover(
      actor: AdminActor,
      id: string,
      data: ArrayBuffer,
    ): Promise<PackResult<"PACK_NOT_FOUND" | ImageError>> {
      if (!(await findOfficial(id))) return { ok: false, code: "PACK_NOT_FOUND" };
      const converted = await toSquareWebpUpload(data, images, limits.packCoverSize);
      if (!converted.ok) return converted;
      const key = `${COVER_PREFIX}${newId()}.webp`;
      await storage.upload(key, converted.webp, "image/webp");
      return replaceCover(actor, id, key);
    },

    removeCover(actor: AdminActor, id: string): Promise<PackResult<"PACK_NOT_FOUND">> {
      return replaceCover(actor, id, null);
    },

    readCover(file: string): Promise<StoredFile | null> {
      return storage.read(`${COVER_PREFIX}${file}`);
    },

    async remove(actor: AdminActor, id: string): Promise<boolean> {
      const pack = await findOfficial(id);
      if (!pack || !(await repository.delete(id))) return false;
      await deleteCover(pack.coverKey);
      await audit.record(actor, "pack.delete", packTarget(id));
      return true;
    },
  };
}

export const packService = createPackService({
  repository: createPrismaPackRepository(prisma),
  audit: auditLog,
  storage,
  images: ffmpegImage,
});
