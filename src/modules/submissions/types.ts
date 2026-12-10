import type { AddSoundError } from "../sounds/types";

export const SUBMISSION_STATUSES = ["PENDING", "NEEDS_CHANGES", "ACCEPTED", "REJECTED"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export type ReviewStatus = Exclude<SubmissionStatus, "PENDING">;

export type Submission = {
  id: string;
  authorId: string;
  name: string;
  category: string | null;
  fileKey: string;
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
