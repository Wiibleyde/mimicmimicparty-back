import { type AudioProcessor, ffmpegAudio } from "../../infra/audio";
import { withTempFile } from "../../infra/ffmpeg";
import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import type { Page, PageQuery } from "../../lib/pagination";
import { checkSound } from "../sounds/analysis";
import { createPrismaSubmissionRepository, type SubmissionRepository } from "./repository";
import type { Submission, SubmitInput, SubmitResult } from "./types";

export type AuthorSubmissionService = ReturnType<typeof createAuthorSubmissionService>;

export function createAuthorSubmissionService({
  repository,
  files,
  audio,
  newId = () => crypto.randomUUID(),
}: {
  repository: SubmissionRepository;
  files: Storage;
  audio: AudioProcessor;
  newId?: () => string;
}) {
  async function store(authorId: string, input: SubmitInput, path: string): Promise<SubmitResult> {
    const check = await checkSound(audio, path);
    if (!check.ok) return check;

    const id = newId();
    const fileKey = `submissions/${id}/original.${check.format.extension}`;
    const { file, name, category, source } = input;
    try {
      await files.upload(fileKey, file, check.format.type);
      const submission = await repository.create({ id, authorId, name, category, source, fileKey });
      return { ok: true, submission };
    } catch (err) {
      await Promise.allSettled([files.delete(fileKey)]);
      throw err;
    }
  }

  return {
    async submit(authorId: string, input: SubmitInput): Promise<SubmitResult> {
      if (input.file.size > limits.soundMaxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
      if ((await repository.countPending(authorId)) >= limits.pendingSubmissionsMax) {
        return { ok: false, code: "TOO_MANY_PENDING" };
      }
      return withTempFile(input.file, (path) => store(authorId, input, path));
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
});
