import { type AudioProcessor, ffmpegAudio } from "../../infra/audio";
import { withTempFile } from "../../infra/ffmpeg";
import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import type { Page, PageQuery } from "../../lib/pagination";
import { moderationService } from "../moderation/service";
import { checkSound } from "../sounds/analysis";
import { fingerprint } from "../sounds/fingerprint";
import { type SoundService, soundService } from "../sounds/service";
import { createPrismaSubmissionRepository, type SubmissionRepository } from "./repository";
import type { Submission, SubmitInput, SubmitResult } from "./types";

export type AuthorSubmissionService = ReturnType<typeof createAuthorSubmissionService>;

export function createAuthorSubmissionService({
  repository,
  files,
  audio,
  sounds,
  isMuted,
  newId = () => crypto.randomUUID(),
}: {
  repository: SubmissionRepository;
  files: Storage;
  audio: AudioProcessor;
  sounds: Pick<SoundService, "hasFileHash">;
  isMuted: (userId: string) => Promise<boolean>;
  newId?: () => string;
}) {
  async function isDuplicate(fileHash: string) {
    const [inLibrary, submitted] = await Promise.all([
      sounds.hasFileHash(fileHash),
      repository.hasActiveFileHash(fileHash),
    ]);
    return inLibrary || submitted;
  }

  async function store(
    authorId: string,
    input: SubmitInput,
    fileHash: string,
    path: string,
  ): Promise<SubmitResult> {
    const check = await checkSound(audio, path);
    if (!check.ok) return check;

    const id = newId();
    const fileKey = `submissions/${id}/original.${check.format.extension}`;
    const { file, name, category, source } = input;
    try {
      await files.upload(fileKey, file, check.format.type);
      const submission = await repository.create({
        id,
        authorId,
        name,
        category,
        source,
        fileKey,
        fileHash,
      });
      return { ok: true, submission };
    } catch (err) {
      await Promise.allSettled([files.delete(fileKey)]);
      throw err;
    }
  }

  return {
    async submit(authorId: string, input: SubmitInput): Promise<SubmitResult> {
      if (await isMuted(authorId)) return { ok: false, code: "ACCOUNT_MUTED" };
      if (input.file.size > limits.soundMaxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
      if ((await repository.countPending(authorId)) >= limits.pendingSubmissionsMax) {
        return { ok: false, code: "TOO_MANY_PENDING" };
      }
      const fileHash = await fingerprint(input.file);
      if (await isDuplicate(fileHash)) return { ok: false, code: "DUPLICATE_SOUND" };
      return withTempFile(input.file, (path) => store(authorId, input, fileHash, path));
    },

    listMine(authorId: string, page: PageQuery): Promise<Page<Submission>> {
      return repository.listByAuthor(authorId, page);
    },
  };
}

export const authorSubmissionService = createAuthorSubmissionService({
  repository: createPrismaSubmissionRepository(prisma),
  files: storage,
  audio: ffmpegAudio,
  sounds: soundService,
  isMuted: (userId) => moderationService.isMuted(userId),
});
