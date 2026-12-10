import type { SubmissionReviewed } from "./types";

type ReviewListener = (review: SubmissionReviewed) => void;

export type SubmissionEvents = ReturnType<typeof createSubmissionEvents>;

export function createSubmissionEvents() {
  const listeners = new Set<ReviewListener>();
  return {
    onReviewed(listener: ReviewListener) {
      listeners.add(listener);
    },
    reviewed(review: SubmissionReviewed) {
      for (const listener of listeners) listener(review);
    },
  };
}

export const submissionEvents = createSubmissionEvents();
