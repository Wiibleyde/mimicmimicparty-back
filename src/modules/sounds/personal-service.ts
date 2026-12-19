import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import { moderationService } from "../moderation/service";
import {
  createPrismaOwnedSoundRepository,
  type OwnedSound,
  type OwnedSoundRepository,
} from "./owned-repository";
import { playbackPath, type SoundService, soundService } from "./service";
import type { DeleteOwnedSoundResult, OwnedSoundError, OwnedSoundInput } from "./types";

export type PersonalSoundService = ReturnType<typeof createPersonalSoundService>;

export type PersonalSound = OwnedSound & { playbackUrl: string };

const withPlayback = ({ id, name, durationMs, createdAt }: OwnedSound): PersonalSound => ({
  id,
  name,
  durationMs,
  createdAt,
  playbackUrl: playbackPath(id),
});

export function createPersonalSoundService({
  repository,
  files,
  sounds,
  isMuted,
}: {
  repository: OwnedSoundRepository;
  files: Storage;
  sounds: Pick<SoundService, "addOwned">;
  isMuted: (userId: string) => Promise<boolean>;
}) {
  const deleteFile = (key: string) =>
    files.delete(key).catch((err) => logger.warn({ err, key }, "Personal sound file not deleted"));

  return {
    async upload(
      ownerId: string,
      input: OwnedSoundInput,
    ): Promise<{ ok: true; sound: PersonalSound } | { ok: false; code: OwnedSoundError }> {
      if (await isMuted(ownerId)) return { ok: false, code: "ACCOUNT_MUTED" };
      if ((await repository.countOwned(ownerId)) >= limits.personalSoundsMax) {
        return { ok: false, code: "TOO_MANY_SOUNDS" };
      }
      const added = await sounds.addOwned(ownerId, input);
      return added.ok ? { ok: true, sound: withPlayback(added.sound) } : added;
    },

    async list(ownerId: string): Promise<PersonalSound[]> {
      return (await repository.listOwned(ownerId)).map(withPlayback);
    },

    async remove(ownerId: string, id: string): Promise<DeleteOwnedSoundResult> {
      const keys = await repository.deleteOwned(ownerId, id);
      if (!keys) return { ok: false, code: "SOUND_NOT_FOUND" };
      if (keys === "REPORTED") return { ok: false, code: "SOUND_REPORTED" };
      await Promise.all([deleteFile(keys.originalKey), deleteFile(keys.playbackKey)]);
      return { ok: true };
    },
  };
}

export const personalSoundService = createPersonalSoundService({
  repository: createPrismaOwnedSoundRepository(prisma),
  files: storage,
  sounds: soundService,
  isMuted: (userId) => moderationService.isMuted(userId),
});
