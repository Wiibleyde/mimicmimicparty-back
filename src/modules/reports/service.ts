import type { createRoomManager } from "../../game/runtime/room-manager";
import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import type { AdminActor } from "../admin/admin-auth";
import { type AuditLog, auditLog } from "../audit/service";
import { type ModerationService, moderationService } from "../moderation/service";
import { roomManager } from "../rooms/manager";
import { type SoundService, soundService } from "../sounds/service";
import { type TakeService, takeService } from "../takes/service";
import { createPrismaReportRepository, type ReportRepository } from "./repository";
import type {
  CreateReportInput,
  CreateReportResult,
  Report,
  ReportAction,
  ReportFilters,
  ResolveResult,
} from "./types";

const REPORT_AUDIO_PREFIX = "reports/";

type Rooms = Pick<ReturnType<typeof createRoomManager>, "get" | "authenticate">;

export type ReportService = ReturnType<typeof createReportService>;

export function createReportService({
  repository,
  rooms,
  takes,
  files,
  sounds,
  moderation,
  audit,
  newId = () => crypto.randomUUID(),
  now = () => new Date(),
}: {
  repository: ReportRepository;
  rooms: Rooms;
  takes: Pick<TakeService, "recording">;
  files: Storage;
  sounds: Pick<SoundService, "update">;
  moderation: Pick<ModerationService, "sanction">;
  audit: AuditLog;
  newId?: () => string;
  now?: () => Date;
}) {
  async function deleteContent(report: Report): Promise<boolean> {
    if (report.targetType === "SOUND" && report.soundId) {
      return (await sounds.update(report.soundId, { active: false })).ok;
    }
    if (!report.audioKey) return false;
    await files.delete(report.audioKey);
    return true;
  }

  return {
    async create({
      code,
      sessionToken,
      target,
      reason,
      comment,
    }: CreateReportInput): Promise<CreateReportResult> {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      const session = rooms.authenticate(code, sessionToken);
      const reporter = room.players.find((p) => p.id === session?.playerId);
      if (!reporter) return { ok: false, code: "INVALID_SESSION" };
      const base = {
        id: newId(),
        reporterId: reporter.userId,
        reporterNickname: reporter.nickname,
        roomCode: code,
        reason,
        comment: comment ?? null,
        audioKey: null,
      };
      if (target.type === "SOUND") {
        if (!room.references.has(target.soundId)) return { ok: false, code: "SOUND_NOT_IN_ROOM" };
        const report = await repository.create({
          ...base,
          targetType: "SOUND",
          soundId: target.soundId,
          reportedUserId: null,
          reportedNickname: null,
          roundId: null,
        });
        return { ok: true, report };
      }
      const reported = room.players.find((p) => p.id === target.playerId);
      if (!reported) return { ok: false, code: "PLAYER_NOT_FOUND" };
      if (reported.id === reporter.id) return { ok: false, code: "CANNOT_REPORT_SELF" };
      const audio = target.roundId && takes.recording(code, target.roundId, reported.id);
      const audioKey = audio ? `${REPORT_AUDIO_PREFIX}${base.id}.mp3` : null;
      if (audio && audioKey) await files.upload(audioKey, audio, "audio/mpeg");
      const report = await repository.create({
        ...base,
        targetType: "PLAYER",
        soundId: null,
        reportedUserId: reported.userId,
        reportedNickname: reported.nickname,
        roundId: target.roundId ?? null,
        audioKey,
      });
      return { ok: true, report };
    },

    list(filters: ReportFilters) {
      return repository.list(filters);
    },

    async audio(id: string) {
      const report = await repository.findById(id);
      return report?.audioKey ? files.read(report.audioKey) : null;
    },

    async resolve(actor: AdminActor, id: string, action: ReportAction): Promise<ResolveResult> {
      const report = await repository.findById(id);
      if (!report) return { ok: false, code: "REPORT_NOT_FOUND" };
      if (report.status !== "OPEN") return { ok: false, code: "REPORT_ALREADY_HANDLED" };
      let resolution: string = action.action;
      if (action.action === "DELETE_CONTENT" && !(await deleteContent(report))) {
        return { ok: false, code: "NOTHING_TO_DELETE" };
      }
      if (action.action === "SANCTION") {
        if (!report.reportedUserId) return { ok: false, code: "TARGET_NOT_SANCTIONABLE" };
        const sanctioned = await moderation.sanction(actor, report.reportedUserId, action.sanction);
        if (!sanctioned.ok) return sanctioned;
        resolution = `SANCTION:${sanctioned.sanction.id}`;
      }
      const handled = await repository.handle(id, {
        status: action.action === "DISMISS" ? "DISMISSED" : "RESOLVED",
        handledById: actor.userId,
        handledAt: now(),
        resolution,
        ...(action.action === "DELETE_CONTENT" &&
          report.targetType === "PLAYER" && { audioKey: null }),
      });
      if (!handled) return { ok: false, code: "REPORT_ALREADY_HANDLED" };
      await audit.record(actor, "report.resolve", { type: "report", id }, { resolution });
      return { ok: true, report: handled };
    },
  };
}

export const reportService = createReportService({
  repository: createPrismaReportRepository(prisma),
  rooms: roomManager,
  takes: takeService,
  files: storage,
  sounds: soundService,
  moderation: moderationService,
  audit: auditLog,
});
