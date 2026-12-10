import { paginate } from "../../lib/pagination";
import type { SubmissionRepository } from "./repository";
import { ACTIVE_STATUSES, isReviewable, type Submission } from "./types";

type SavedSubmission = Partial<Submission> & Pick<Submission, "authorId" | "name" | "fileKey">;

export function createMemorySubmissionRepository(): SubmissionRepository & {
  save(submission: SavedSubmission): Submission;
} {
  const submissions = new Map<string, Submission>();

  function save(input: SavedSubmission): Submission {
    const submission: Submission = {
      id: crypto.randomUUID(),
      category: null,
      source: null,
      fileHash: null,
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
  }

  const all = () => [...submissions.values()];

  return {
    save,
    async create(submission) {
      return { ...save(submission) };
    },
    async list(status, page) {
      return paginate(
        all().filter((s) => !status || s.status === status),
        page,
      );
    },
    async listByAuthor(authorId, page) {
      return paginate(
        all()
          .filter((s) => s.authorId === authorId)
          .reverse(),
        page,
      );
    },
    async countPending(authorId) {
      return all().filter((s) => s.authorId === authorId && s.status === "PENDING").length;
    },
    async hasActiveFileHash(fileHash) {
      return all().some((s) => s.fileHash === fileHash && ACTIVE_STATUSES.includes(s.status));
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
