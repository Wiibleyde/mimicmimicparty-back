import type { AnalysisError } from "../sounds/analysis";
import type { AddSoundError } from "../sounds/types";

export const SUBMISSION_STATUSES = ["PENDING", "NEEDS_CHANGES", "ACCEPTED", "REJECTED"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export type ReviewStatus = Exclude<SubmissionStatus, "PENDING">;
export const ACTIVE_STATUSES: SubmissionStatus[] = ["PENDING", "ACCEPTED"];

export type Submission = {
  id: string;
  authorId: string;
  name: string;
  category: string | null;
  fileKey: string;
  fileHash: string | null;
  source: string | null;
  status: SubmissionStatus;
  reviewerId: string | null;
  reviewedAt: Date | null;
  reviewComment: string | null;
  soundId: string | null;
  createdAt: Date;
};

export type Review = {
  status: ReviewStatus;
  reviewerId: string | null;
  reviewedAt: Date;
  reviewComment: string | null;
  soundId: string | null;
};

/** Une acceptation réservée mais jamais terminée (crash) se reprend après `staleBefore`. */
export const isReviewable = (
  submission: Pick<Submission, "status" | "soundId" | "reviewedAt">,
  staleBefore: Date,
) =>
  submission.status === "PENDING" ||
  (submission.status === "ACCEPTED" &&
    submission.soundId === null &&
    submission.reviewedAt !== null &&
    submission.reviewedAt < staleBefore);

export type SubmissionFields = Partial<
  Pick<Submission, "status" | "reviewerId" | "reviewedAt" | "reviewComment" | "soundId">
>;

export type SubmissionReviewed = Pick<Submission, "id" | "authorId" | "name"> & {
  status: ReviewStatus;
  comment: string | null;
};

export type AcceptOverrides = { name?: string; category?: string | null; aliases?: string[] };

export type ReviewError =
  | "SUBMISSION_NOT_FOUND"
  | "ALREADY_REVIEWED"
  | "SUBMISSION_FILE_MISSING"
  | AddSoundError;

export type ReviewResult = { ok: true; submission: Submission } | { ok: false; code: ReviewError };

export type DeclineResult =
  | { ok: true; submission: Submission }
  | { ok: false; code: "SUBMISSION_NOT_FOUND" | "ALREADY_REVIEWED" };

export type NewSubmission = Pick<
  Submission,
  "id" | "authorId" | "name" | "category" | "source" | "fileKey"
> & { fileHash: string };

export type SubmitInput = Pick<Submission, "name" | "category" | "source"> & { file: Blob };

export type SubmitError =
  | AnalysisError
  | "ACCOUNT_MUTED"
  | "FILE_TOO_LARGE"
  | "TOO_MANY_PENDING"
  | "DUPLICATE_SOUND";

export type SubmitResult = { ok: true; submission: Submission } | { ok: false; code: SubmitError };
