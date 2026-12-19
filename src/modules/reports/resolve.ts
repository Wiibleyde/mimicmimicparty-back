import type { Storage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { logger } from "../../lib/logger";
import type { AdminActor } from "../admin/admin-auth";
import type { AuditLog } from "../audit/service";
import type { ModerationService } from "../moderation/service";
import type { SoundService } from "../sounds/service";
import type { ReportRepository } from "./repository";
import {
  isHandleable,
  type Report,
  type ReportAction,
  type ResolveError,
  type ResolveResult,
} from "./types";

const REOPENED = { status: "OPEN", handledById: null, handledAt: null, resolution: null } as const;

export function createReportResolution({
  repository,
  files,
  sounds,
  moderation,
  audit,
  now,
}: {
  repository: ReportRepository;
  files: Storage;
  sounds: Pick<SoundService, "update">;
  moderation: Pick<ModerationService, "sanction">;
  audit: AuditLog;
  now: () => Date;
}) {
  async function applyAction(
    actor: AdminActor,
    report: Report,
    action: ReportAction,
  ): Promise<{ ok: true; resolution: string } | { ok: false; code: ResolveError }> {
    if (action.action === "SANCTION") {
      if (!report.reportedUserId) return { ok: false, code: "TARGET_NOT_SANCTIONABLE" };
      const sanctioned = await moderation.sanction(actor, report.reportedUserId, action.sanction);
      if (!sanctioned.ok) return sanctioned;
      return { ok: true, resolution: `SANCTION:${sanctioned.sanction.id}` };
    }
    if (action.action === "DELETE_CONTENT" && report.targetType === "SOUND") {
      const removed = report.soundId
        ? await sounds.update(report.soundId, { active: false })
        : null;
      if (!removed?.ok) return { ok: false, code: "NOTHING_TO_DELETE" };
    }
    return { ok: true, resolution: action.action };
  }

  function precheck(report: Report, action: ReportAction): ResolveError | null {
    if (action.action === "DELETE_CONTENT" && report.targetType === "PLAYER" && !report.audioKey) {
      return "NOTHING_TO_DELETE";
    }
    if (action.action === "SANCTION" && !report.reportedUserId) return "TARGET_NOT_SANCTIONABLE";
    return null;
  }

  async function resolve(
    actor: AdminActor,
    id: string,
    action: ReportAction,
  ): Promise<ResolveResult> {
    const report = await repository.findById(id);
    if (!report) return { ok: false, code: "REPORT_NOT_FOUND" };
    const staleBefore = new Date(now().getTime() - limits.reviewClaimTimeoutMs);
    if (!isHandleable(report, staleBefore)) return { ok: false, code: "REPORT_ALREADY_HANDLED" };
    const invalid = precheck(report, action);
    if (invalid) return { ok: false, code: invalid };
    const claimed = await repository.handle(
      id,
      {
        status: action.action === "DISMISS" ? "DISMISSED" : "RESOLVED",
        handledById: actor.userId,
        handledAt: now(),
        resolution: null,
      },
      staleBefore,
    );
    if (!claimed) return { ok: false, code: "REPORT_ALREADY_HANDLED" };
    const applied = await applyAction(actor, report, action);
    if (!applied.ok) {
      await repository.update(id, REOPENED);
      return applied;
    }
    let handled = await repository.update(id, { resolution: applied.resolution });
    if (report.audioKey) {
      try {
        await files.delete(report.audioKey);
        handled = await repository.update(id, { audioKey: null });
      } catch (error) {
        logger.error({ err: error, reportId: id }, "Suppression de l'extrait vocal impossible");
      }
    }
    await audit.record(
      actor,
      "report.resolve",
      { type: "report", id },
      { resolution: applied.resolution },
    );
    return { ok: true, report: handled };
  }

  return { resolve };
}
