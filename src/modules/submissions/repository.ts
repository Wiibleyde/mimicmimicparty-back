import type { PrismaClient } from "../../generated/prisma/client";
import { type Page, type PageQuery, skipTake } from "../../lib/pagination";
import {
  ACTIVE_STATUSES,
  type NewSubmission,
  type Review,
  type Submission,
  type SubmissionFields,
  type SubmissionStatus,
} from "./types";

export interface SubmissionRepository {
  create(submission: NewSubmission): Promise<Submission>;
  list(status: SubmissionStatus | undefined, page: PageQuery): Promise<Page<Submission>>;
  listByAuthor(authorId: string, page: PageQuery): Promise<Page<Submission>>;
  countPending(authorId: string): Promise<number>;
  hasActiveFileHash(fileHash: string): Promise<boolean>;
  findById(id: string): Promise<Submission | null>;
  /** N'écrit que si la proposition est encore à traiter : deux modérateurs ne la traitent pas deux fois. */
  review(id: string, review: Review, staleBefore: Date): Promise<Submission | null>;
  update(id: string, fields: SubmissionFields): Promise<Submission>;
}

export function createPrismaSubmissionRepository(prisma: PrismaClient): SubmissionRepository {
  return {
    create(submission) {
      return prisma.soundSubmission.create({ data: submission });
    },
    async list(status, page) {
      const where = status ? { status } : {};
      const [items, total] = await prisma.$transaction([
        prisma.soundSubmission.findMany({
          where,
          orderBy: { createdAt: "asc" },
          ...skipTake(page),
        }),
        prisma.soundSubmission.count({ where }),
      ]);
      return { items, total };
    },
    async listByAuthor(authorId, page) {
      const where = { authorId };
      const [items, total] = await prisma.$transaction([
        prisma.soundSubmission.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          ...skipTake(page),
        }),
        prisma.soundSubmission.count({ where }),
      ]);
      return { items, total };
    },
    countPending(authorId) {
      return prisma.soundSubmission.count({ where: { authorId, status: "PENDING" } });
    },
    async hasActiveFileHash(fileHash) {
      const where = { fileHash, status: { in: ACTIVE_STATUSES } };
      return (await prisma.soundSubmission.count({ where, take: 1 })) > 0;
    },
    findById(id) {
      return prisma.soundSubmission.findUnique({ where: { id } });
    },
    update(id, fields) {
      return prisma.soundSubmission.update({ where: { id }, data: fields });
    },
    async review(id, review, staleBefore) {
      const { count } = await prisma.soundSubmission.updateMany({
        where: {
          id,
          OR: [
            { status: "PENDING" },
            { status: "ACCEPTED", soundId: null, reviewedAt: { lt: staleBefore } },
          ],
        },
        data: review,
      });
      return count === 0 ? null : prisma.soundSubmission.findUnique({ where: { id } });
    },
  };
}
