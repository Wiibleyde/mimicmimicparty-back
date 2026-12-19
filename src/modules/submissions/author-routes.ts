import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { pageBody } from "../../http/pagination";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { accountRateKey, currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { addSoundErrors, soundBodyLimit } from "../sounds/routes";
import { mySubmissionsRoute, submitSoundRoute } from "./author-route-definitions";
import { type AuthorSubmissionService, authorSubmissionService } from "./author-service";
import type { Submission, SubmitError } from "./types";

const submitErrors = {
  ...addSoundErrors,
  ACCOUNT_MUTED: {
    status: 403,
    message: "Ton compte est rendu muet : tu ne peux pas proposer de son",
  },
  DUPLICATE_SOUND: {
    status: 409,
    message: "Ce son est déjà dans la bibliothèque ou en attente de modération",
  },
  TOO_MANY_PENDING: {
    status: 409,
    message: `Tu as déjà ${limits.pendingSubmissionsMax} propositions en attente de modération`,
  },
} as const satisfies Record<SubmitError, { status: number; message: string }>;

const toAuthorBody = ({
  id,
  name,
  category,
  source,
  status,
  reviewComment,
  reviewedAt,
  soundId,
  createdAt,
}: Submission) => ({
  id,
  name,
  category,
  source,
  status,
  reviewComment,
  reviewedAt: reviewedAt?.toISOString() ?? null,
  soundId,
  createdAt: createdAt.toISOString(),
});

export function createAuthorSubmissionRoutes({
  submissions,
  accounts,
}: {
  submissions: AuthorSubmissionService;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  const session = [loadAccount(accounts), requireAccount] as const;
  router.use("/me/submissions", ...session);
  router.post(
    "/submissions",
    ...session,
    rateLimit(limits.submissionRate, accountRateKey),
    soundBodyLimit,
  );

  return router
    .openapi(submitSoundRoute, async (c) => {
      const { file, name, category, source } = c.req.valid("form");
      const result = await submissions.submit(currentAccount(c).id, {
        file,
        name,
        category: category || null,
        source: source || null,
      });
      if (!result.ok) {
        const { status, message } = submitErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(toAuthorBody(result.submission), 201);
    })
    .openapi(mySubmissionsRoute, async (c) => {
      const query = c.req.valid("query");
      const list = await submissions.listMine(currentAccount(c).id, query);
      return c.json(pageBody(list, query, toAuthorBody), 200);
    });
}

export const authorSubmissionRoutes = createAuthorSubmissionRoutes({
  submissions: authorSubmissionService,
  accounts: accountService,
});
