import { FfmpegError, withTempFile } from "../../infra/ffmpeg";
import { ffmpegImage, type ImageFormat, type ImageProcessor } from "../../infra/image";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import type { AccountRepository } from "../auth/repository";
import { accountRepository } from "../auth/service";
import type { Account } from "../auth/types";
import { detectImageFormat } from "./image-format";
import type { AvatarError, ProfileResult } from "./types";

const AVATAR_PREFIX = "avatars/";
const SIGNATURE_BYTES = 12;

type Converted = { ok: true; webp: ArrayBuffer } | { ok: false; code: AvatarError };

export type ProfileService = ReturnType<typeof createProfileService>;

export function createProfileService({
  repository,
  storage,
  images,
  newId = () => crypto.randomUUID(),
}: {
  repository: AccountRepository;
  storage: Storage;
  images: ImageProcessor;
  newId?: () => string;
}) {
  async function convert(path: string, format: ImageFormat): Promise<Converted> {
    const dimensions = await images.dimensions(path, format);
    if (!dimensions) return { ok: false, code: "INVALID_IMAGE" };
    const { width, height } = dimensions;
    if (Math.max(width, height) > limits.avatarMaxDimension) {
      return { ok: false, code: "IMAGE_DIMENSIONS_TOO_LARGE" };
    }
    try {
      return { ok: true, webp: await images.toSquareWebp(path, format, limits.avatarSize) };
    } catch (err) {
      if (!(err instanceof FfmpegError)) throw err;
      logger.warn({ err, format }, "Avatar conversion failed");
      return { ok: false, code: "INVALID_IMAGE" };
    }
  }

  async function replaceAvatar(account: Account, avatarKey: string | null): Promise<Account> {
    const updated = await repository.update(account.id, { avatarKey });
    if (updated === "CONFLICT") throw new Error("Unexpected conflict on avatar update");
    if (account.avatarKey) {
      await storage
        .delete(account.avatarKey)
        .catch((err) => logger.warn({ err, key: account.avatarKey }, "Old avatar not deleted"));
    }
    return updated;
  }

  return {
    async updatePseudo(account: Account, pseudo: string): Promise<ProfileResult<"PSEUDO_TAKEN">> {
      const updated = await repository.update(account.id, { pseudo });
      if (updated === "CONFLICT") return { ok: false, code: "PSEUDO_TAKEN" };
      return { ok: true, account: updated };
    },

    async setAvatar(account: Account, data: ArrayBuffer): Promise<ProfileResult<AvatarError>> {
      const format = detectImageFormat(new Uint8Array(data.slice(0, SIGNATURE_BYTES)));
      if (!format) return { ok: false, code: "UNSUPPORTED_FORMAT" };
      const converted = await withTempFile(new Blob([data]), (path) => convert(path, format));
      if (!converted.ok) return converted;
      const key = `${AVATAR_PREFIX}${newId()}.webp`;
      await storage.upload(key, converted.webp, "image/webp");
      return { ok: true, account: await replaceAvatar(account, key) };
    },

    async removeAvatar(account: Account): Promise<Account> {
      return replaceAvatar(account, null);
    },

    readAvatar(file: string): Promise<StoredFile | null> {
      return storage.read(`${AVATAR_PREFIX}${file}`);
    },
  };
}

export const profileService = createProfileService({
  repository: accountRepository,
  storage,
  images: ffmpegImage,
});
