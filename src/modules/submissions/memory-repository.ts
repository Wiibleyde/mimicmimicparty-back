import { paginate } from "../../lib/pagination";
import type { SubmissionRepository } from "./repository";
import { isReviewable, type Submission } from "./types";

export function createMemorySubmissionRepository(): SubmissionRepository & {
  save(
    submission: Partial<Submission> & Pick<Submission, "authorId" | "name" | "fileKey">,
  ): Submission;
} {
  const submissions = new Map<string, Submission>();
  return {
    save(input) {
      const submission: Submission = {
        id: crypto.randomUUID(),
        category: null,
        source: null,
        status: "PENDING",
        reviewerId: null,
        reviewedAt: null,
        reviewComment: null,
        soundId: null,
        createdAt: new Date(),
        ...input,
      };
      submissions.set(submission.id, submission);
      return submission;
    },
    async list(status, page) {
      return paginate(
        [...submissions.values()].filter((s) => !status || s.status === status),
        page,
      );
    },
    async findById(id) {
      return submissions.get(id) ?? null;
    },
    async update(id, fields) {
      const submission = submissions.get(id);
      if (!submission) throw new Error(`Submission ${id} not found`);
      Object.assign(submission, fields);
      return { ...submission };
    },
    async review(id, review, staleBefore) {
      const submission = submissions.get(id);
      if (!submission || !isReviewable(submission, staleBefore)) return null;
      Object.assign(submission, review);
      return { ...submission };
    },
  };
}
