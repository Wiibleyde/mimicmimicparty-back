import { prisma } from "../../infra/prisma";
import { type Storage, type StoredFile, storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import type { PageQuery } from "../../lib/pagination";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditLog, auditLog } from "../audit/service";
import { audioTypeOfKey } from "../sounds/analysis";
import { type SoundService, soundService } from "../sounds/service";
import { type SubmissionEvents, submissionEvents } from "./events";
import { createPrismaSubmissionRepository, type SubmissionRepository } from "./repository";
import {
  type AcceptOverrides,
  type DeclineResult,
  isReviewable,
  type Review,
  type ReviewResult,
  type ReviewStatus,
  type Submission,
  type SubmissionStatus,
} from "./types";

export type SubmissionService = ReturnType<typeof createSubmissionService>;

const ACTIONS: Record<ReviewStatus, string> = {
  ACCEPTED: "submission.accept",
  REJECTED: "submission.reject",
  NEEDS_CHANGES: "submission.request_changes",
};

const REOPENED = {
  status: "PENDING",
  reviewerId: null,
  reviewedAt: null,
  reviewComment: null,
  soundId: null,
} as const;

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
  const staleBefore = () => new Date(now().getTime() - limits.reviewClaimTimeoutMs);

  async function pending(id: string): Promise<DeclineResult> {
    const submission = await repository.findById(id);
    if (!submission) return { ok: false, code: "SUBMISSION_NOT_FOUND" };
    if (!isReviewable(submission, staleBefore())) return { ok: false, code: "ALREADY_REVIEWED" };
    return { ok: true, submission };
  }

  function reviewFields(actor: AdminActor, status: ReviewStatus, comment: string | null): Review {
    return {
      status,
      reviewerId: actor.userId,
      reviewedAt: now(),
      reviewComment: comment,
      soundId: null,
    };
  }

  async function reviewed(
    actor: AdminActor,
    submission: Submission,
    status: ReviewStatus,
  ): Promise<DeclineResult> {
    const { id, authorId, name, reviewComment: comment, soundId } = submission;
    await audit.record(actor, ACTIONS[status], { type: "submission", id }, { comment, soundId });
    events.reviewed({ id, authorId, name, status, comment });
    return { ok: true, submission };
  }

  return {
    list(status: SubmissionStatus | undefined, page: PageQuery) {
      return repository.list(status, page);
    },

    async audio(id: string): Promise<{ file: StoredFile; type: string } | null> {
      const submission = await repository.findById(id);
      const file = submission && (await files.read(submission.fileKey));
      return file ? { file, type: audioTypeOfKey(submission.fileKey) } : null;
    },

    async accept(actor: AdminActor, id: string, overrides: AcceptOverrides): Promise<ReviewResult> {
      const found = await pending(id);
      if (!found.ok) return found;
      const { submission } = found;
      const file = await files.read(submission.fileKey);
      if (!file) return { ok: false, code: "SUBMISSION_FILE_MISSING" };
      if (!(await repository.review(id, reviewFields(actor, "ACCEPTED", null), staleBefore()))) {
        return { ok: false, code: "ALREADY_REVIEWED" };
      }
      const added = await sounds
        .add({
          file: wholeFile(file),
          name: overrides.name ?? submission.name,
          aliases: overrides.aliases ?? [],
          category: overrides.category === undefined ? submission.category : overrides.category,
        })
        .catch(async (error: unknown) => {
          await repository.update(id, REOPENED);
          throw error;
        });
      if (!added.ok) {
        await repository.update(id, REOPENED);
        return added;
      }
      const accepted = await repository.update(id, { soundId: added.sound.id });
      // Le son créé a sa propre copie : un échec laisse seulement un fichier inutile.
      await files.delete(submission.fileKey).catch((err: unknown) => {
        logger.error({ err, submissionId: id }, "Suppression du fichier proposé impossible");
      });
      return reviewed(actor, accepted, "ACCEPTED");
    },

    async decline(
      actor: AdminActor,
      id: string,
      status: Exclude<ReviewStatus, "ACCEPTED">,
      comment: string,
    ): Promise<DeclineResult> {
      const found = await pending(id);
      if (!found.ok) return found;
      const declined = await repository.review(
        id,
        reviewFields(actor, status, comment),
        staleBefore(),
      );
      if (!declined) return { ok: false, code: "ALREADY_REVIEWED" };
      return reviewed(actor, declined, status);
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
