import type { createRoomManager } from "../../game/runtime/room-manager";
import { prisma } from "../../infra/prisma";
import { type Storage, storage } from "../../infra/storage";
import { type AuditLog, auditLog } from "../audit/service";
import { type ModerationService, moderationService } from "../moderation/service";
import { roomManager } from "../rooms/manager";
import { type SoundService, soundService } from "../sounds/service";
import { type TakeService, takeService } from "../takes/service";
import { createPrismaReportRepository, type ReportRepository } from "./repository";
import { createReportResolution } from "./resolve";
import type { CreateReportInput, CreateReportResult, NewReport, ReportFilters } from "./types";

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
  sounds: Pick<SoundService, "update" | "ownerId">;
  moderation: Pick<ModerationService, "sanction">;
  audit: AuditLog;
  newId?: () => string;
  now?: () => Date;
}) {
  async function playerReport(
    room: NonNullable<ReturnType<Rooms["get"]>>,
    base: Omit<
      NewReport,
      "targetType" | "soundId" | "reportedUserId" | "reportedNickname" | "roundId" | "camera"
    >,
    reporterId: string,
    { playerId, roundId, camera = false }: { playerId: string; roundId?: string; camera?: boolean },
  ): Promise<CreateReportResult> {
    const reported = room.players.find((p) => p.id === playerId);
    if (!reported) return { ok: false, code: "PLAYER_NOT_FOUND" };
    if (reported.id === reporterId) return { ok: false, code: "CANNOT_REPORT_SELF" };
    const audio = !camera && roundId && takes.recording(room.code, roundId, reported.id);
    const key = {
      roomCode: base.roomCode,
      reporterNickname: base.reporterNickname,
      targetType: "PLAYER" as const,
      reportedNickname: reported.nickname,
      soundId: null,
      roundId: audio ? roundId : null,
      camera,
    };
    if (await repository.hasOpen(key)) return { ok: false, code: "ALREADY_REPORTED" };
    const audioKey = audio ? `${REPORT_AUDIO_PREFIX}${base.id}.mp3` : null;
    if (audio && audioKey) await files.upload(audioKey, audio, "audio/mpeg");
    try {
      const report = await repository.create({
        ...base,
        ...key,
        reportedUserId: reported.userId,
        audioKey,
      });
      return { ok: true, report };
    } catch (error) {
      if (audioKey) await files.delete(audioKey);
      throw error;
    }
  }

  const { resolve } = createReportResolution({ repository, files, sounds, moderation, audit, now });

  return {
    resolve,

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
      if (target.type === "PLAYER") return playerReport(room, base, reporter.id, target);
      if (!room.references.has(target.soundId) && !room.soundNames.has(target.soundId))
        return { ok: false, code: "SOUND_NOT_IN_ROOM" };
      const key = {
        roomCode: code,
        reporterNickname: reporter.nickname,
        targetType: "SOUND" as const,
        reportedNickname: null,
        soundId: target.soundId,
        roundId: null,
        camera: false,
      };
      if (await repository.hasOpen(key)) return { ok: false, code: "ALREADY_REPORTED" };
      const reportedUserId = (await sounds.ownerId(target.soundId)) ?? null;
      const report = await repository.create({ ...base, ...key, reportedUserId });
      return { ok: true, report };
    },

    list(filters: ReportFilters) {
      return repository.list(filters);
    },

    async audio(id: string) {
      const report = await repository.findById(id);
      return report?.audioKey ? files.read(report.audioKey) : null;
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
