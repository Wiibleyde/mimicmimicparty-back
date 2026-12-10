import { prisma } from "../../infra/prisma";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import type { PageQuery } from "../../lib/pagination";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditLog, auditLog } from "../audit/service";
import { type SoundService, soundService } from "../sounds/service";
import { type SubmissionEvents, submissionEvents } from "./events";
import { createPrismaSubmissionRepository, type SubmissionRepository } from "./repository";
import type {
  AcceptOverrides,
  DeclineResult,
  Review,
  ReviewResult,
  ReviewStatus,
  Submission,
  SubmissionStatus,
} from "./types";

export type SubmissionService = ReturnType<typeof createSubmissionService>;

const ACTIONS: Record<ReviewStatus, string> = {
  ACCEPTED: "submission.accept",
  REJECTED: "submission.reject",
  NEEDS_CHANGES: "submission.request_changes",
};

const wholeFile = (file: StoredFile) => file.slice(0, file.size);

export function createSubmissionService({
  repository,
  files,
  sounds,
  audit,
  events,
  now = () => new Date(),
}: {
  repository: SubmissionRepository;
  files: Storage;
  sounds: Pick<SoundService, "add">;
  audit: AuditLog;
  events: SubmissionEvents;
  now?: () => Date;
}) {
  async function pending(id: string): Promise<DeclineResult> {
    const submission = await repository.findById(id);
    if (!submission) return { ok: false, code: "SUBMISSION_NOT_FOUND" };
    if (submission.status !== "PENDING") return { ok: false, code: "ALREADY_REVIEWED" };
    return { ok: true, submission };
  }

  async function review(
    actor: AdminActor,
    submission: Submission,
    status: ReviewStatus,
    comment: string | null,
    soundId: string | null = null,
  ): Promise<DeclineResult> {
    const fields: Review = {
      status,
      reviewerId: actor.userId,
      reviewedAt: now(),
      reviewComment: comment,
      soundId,
    };
    const reviewed = await repository.review(submission.id, fields);
    if (!reviewed) return { ok: false, code: "ALREADY_REVIEWED" };
    await audit.record(
      actor,
      ACTIONS[status],
      { type: "submission", id: submission.id },
      { comment, soundId },
    );
    const { id, authorId, name } = reviewed;
    events.reviewed({ id, authorId, name, status, comment });
    return { ok: true, submission: reviewed };
  }

  return {
    list(status: SubmissionStatus | undefined, page: PageQuery) {
      return repository.list(status, page);
    },

    async audio(id: string): Promise<StoredFile | null> {
      const submission = await repository.findById(id);
      return submission && files.read(submission.fileKey);
    },

    async accept(actor: AdminActor, id: string, overrides: AcceptOverrides): Promise<ReviewResult> {
      const found = await pending(id);
      if (!found.ok) return found;
      const { submission } = found;
      const file = await files.read(submission.fileKey);
      if (!file) return { ok: false, code: "SUBMISSION_FILE_MISSING" };
      const added = await sounds.add({
        file: wholeFile(file),
        name: overrides.name ?? submission.name,
        aliases: overrides.aliases ?? [],
        category: overrides.category === undefined ? submission.category : overrides.category,
      });
      if (!added.ok) return added;
      return review(actor, submission, "ACCEPTED", null, added.sound.id);
    },

    async decline(
      actor: AdminActor,
      id: string,
      status: Exclude<ReviewStatus, "ACCEPTED">,
      comment: string,
    ): Promise<DeclineResult> {
      const found = await pending(id);
      if (!found.ok) return found;
      return review(actor, found.submission, status, comment);
    },
  };
}

export const submissionService = createSubmissionService({
  repository: createPrismaSubmissionRepository(prisma),
  files: storage,
  sounds: soundService,
  audit: auditLog,
  events: submissionEvents,
});
