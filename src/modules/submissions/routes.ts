import { errorBody } from "../../http/errors";
import { pageBody } from "../../http/pagination";
import { sendRanged } from "../../http/range";
import { createRouter } from "../../http/router";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import { addSoundErrors } from "../sounds/routes";
import {
  acceptSubmissionRoute,
  declineSubmissionRoute,
  listSubmissionsRoute,
  submissionAudioRoute,
} from "./route-definitions";
import { type SubmissionService, submissionService } from "./service";
import type { ReviewError, Submission } from "./types";

const reviewErrors = {
  ...addSoundErrors,
  SUBMISSION_NOT_FOUND: { status: 404, message: "Aucune proposition ne correspond à cet id" },
  ALREADY_REVIEWED: { status: 409, message: "Cette proposition a déjà été traitée" },
  SUBMISSION_FILE_MISSING: { status: 422, message: "Le fichier de la proposition est introuvable" },
} as const satisfies Record<ReviewError, { status: number; message: string }>;

const declineErrors = {
  SUBMISSION_NOT_FOUND: reviewErrors.SUBMISSION_NOT_FOUND,
  ALREADY_REVIEWED: reviewErrors.ALREADY_REVIEWED,
} as const;

const toBody = ({ createdAt, reviewedAt, fileKey, fileHash, ...submission }: Submission) => ({
  ...submission,
  createdAt: createdAt.toISOString(),
  reviewedAt: reviewedAt?.toISOString() ?? null,
  audioUrl: `/admin/submissions/${submission.id}/audio`,
});

export function createSubmissionRoutes({
  submissions,
  auth,
}: {
  submissions: SubmissionService;
  auth: AdminAuthOptions;
}) {
  const router = createRouter();
  router.use("/admin/submissions/*", ...adminAuth("moderation", auth));

  return router
    .openapi(listSubmissionsRoute, async (c) => {
      const { status, page, pageSize } = c.req.valid("query");
      const list = await submissions.list(status, { page, pageSize });
      return c.json(pageBody(list, { page, pageSize }, toBody), 200);
    })
    .openapi(submissionAudioRoute, async (c) => {
      const audio = await submissions.audio(c.req.valid("param").id);
      if (!audio)
        return c.json(
          errorBody("SUBMISSION_NOT_FOUND", reviewErrors.SUBMISSION_NOT_FOUND.message),
          404,
        );
      const { file, type } = audio;
      return sendRanged(c, file.slice(0, file.size), c.req.valid("header").range, {
        "Content-Type": type,
        "Cache-Control": "no-store",
      });
    })
    .openapi(acceptSubmissionRoute, async (c) => {
      const result = await submissions.accept(
        adminActor(c),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (result.ok) return c.json(toBody(result.submission), 200);
      const { status, message } = reviewErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(declineSubmissionRoute, async (c) => {
      const { status: decision, comment } = c.req.valid("json");
      const result = await submissions.decline(
        adminActor(c),
        c.req.valid("param").id,
        decision,
        comment,
      );
      if (result.ok) return c.json(toBody(result.submission), 200);
      const { status, message } = declineErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    });
}

export const submissionRoutes = createSubmissionRoutes({
  submissions: submissionService,
  auth: adminAuthOptions,
});
