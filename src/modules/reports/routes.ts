import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { pageBody } from "../../http/pagination";
import { sendRanged } from "../../http/range";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import { sanctionErrors } from "../moderation/routes";
import {
  createReportRoute,
  listReportsRoute,
  reportAudioRoute,
  resolveReportRoute,
} from "./route-definitions";
import { type ReportService, reportService } from "./service";
import type { CreateReportError, Report, ResolveError } from "./types";

const createErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  INVALID_SESSION: { status: 401, message: "Session absente ou invalide" },
  PLAYER_NOT_FOUND: { status: 404, message: "Ce joueur n'est pas dans la salle" },
  CANNOT_REPORT_SELF: { status: 400, message: "Impossible de se signaler soi-même" },
  SOUND_NOT_IN_ROOM: { status: 404, message: "Ce son n'a pas été joué dans cette partie" },
  ALREADY_REPORTED: { status: 409, message: "Tu as déjà signalé ce contenu" },
} as const satisfies Record<CreateReportError, { status: number; message: string }>;

const resolveErrors = {
  ...sanctionErrors,
  REPORT_NOT_FOUND: { status: 404, message: "Aucun signalement ne correspond à cet id" },
  REPORT_ALREADY_HANDLED: { status: 409, message: "Ce signalement a déjà été traité" },
  NOTHING_TO_DELETE: { status: 422, message: "Aucun contenu conservé pour ce signalement" },
  TARGET_NOT_SANCTIONABLE: { status: 422, message: "La cible n'a pas de compte à sanctionner" },
} as const satisfies Record<ResolveError, { status: number; message: string }>;

const toBody = ({ createdAt, handledAt, audioKey, ...report }: Report) => ({
  ...report,
  createdAt: createdAt.toISOString(),
  handledAt: handledAt?.toISOString() ?? null,
  audioUrl: audioKey ? `/admin/reports/${report.id}/audio` : null,
});

export function createReportRoutes({
  reports,
  auth,
}: {
  reports: ReportService;
  auth: AdminAuthOptions;
}) {
  const router = createRouter();
  router.use("/rooms/:code/reports", rateLimit(limits.reportRate));
  router.use("/admin/reports/*", ...adminAuth("moderation", auth));

  return router
    .openapi(createReportRoute, async (c) => {
      const result = await reports.create({
        code: c.req.valid("param").code,
        sessionToken: bearerToken(c),
        ...c.req.valid("json"),
      });
      if (!result.ok) {
        const { status, message } = createErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json({ id: result.report.id }, 201);
    })
    .openapi(listReportsRoute, async (c) => {
      const query = c.req.valid("query");
      const { page, pageSize } = query;
      return c.json(pageBody(await reports.list(query), { page, pageSize }, toBody), 200);
    })
    .openapi(reportAudioRoute, async (c) => {
      const file = await reports.audio(c.req.valid("param").id);
      if (!file)
        return c.json(errorBody("REPORT_NOT_FOUND", resolveErrors.REPORT_NOT_FOUND.message), 404);
      return sendRanged(c, file.slice(0, file.size), c.req.valid("header").range, {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      });
    })
    .openapi(resolveReportRoute, async (c) => {
      const result = await reports.resolve(
        adminActor(c),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (result.ok) return c.json(toBody(result.report), 200);
      const { status, message } = resolveErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    });
}

export const reportRoutes = createReportRoutes({ reports: reportService, auth: adminAuthOptions });
