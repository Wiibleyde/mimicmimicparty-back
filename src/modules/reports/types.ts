import type { PageQuery } from "../../lib/pagination";
import type { SanctionError, SanctionInput } from "../moderation/types";

export const REPORT_REASONS = ["OFFENSIVE_AUDIO", "OFFENSIVE_NAME", "CHEATING", "OTHER"] as const;
type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_STATUSES = ["OPEN", "DISMISSED", "RESOLVED"] as const;
type ReportStatus = (typeof REPORT_STATUSES)[number];

export type Report = {
  id: string;
  reporterId: string | null;
  reporterNickname: string;
  targetType: "PLAYER" | "SOUND";
  reportedUserId: string | null;
  reportedNickname: string | null;
  soundId: string | null;
  roomCode: string;
  roundId: string | null;
  camera: boolean;
  reason: ReportReason;
  comment: string | null;
  audioKey: string | null;
  status: ReportStatus;
  handledById: string | null;
  handledAt: Date | null;
  resolution: string | null;
  createdAt: Date;
};

export type NewReport = Omit<
  Report,
  "status" | "handledById" | "handledAt" | "resolution" | "createdAt"
>;

export type ReportHandling = Pick<Report, "status" | "handledById" | "handledAt" | "resolution">;

/** Un traitement réservé mais jamais terminé (crash) garde `resolution` à null et se reprend après `staleBefore`. */
export const isHandleable = (
  report: Pick<Report, "status" | "resolution" | "handledAt">,
  staleBefore: Date,
) =>
  report.status === "OPEN" ||
  (report.resolution === null && report.handledAt !== null && report.handledAt < staleBefore);

export type ReportTargetKey = Pick<
  Report,
  | "roomCode"
  | "reporterNickname"
  | "targetType"
  | "reportedNickname"
  | "soundId"
  | "roundId"
  | "camera"
>;

type ReportTarget =
  | { type: "PLAYER"; playerId: string; roundId?: string; camera?: boolean }
  | { type: "SOUND"; soundId: string };

export type CreateReportInput = {
  code: string;
  sessionToken: string;
  target: ReportTarget;
  reason: ReportReason;
  comment?: string;
};

export type CreateReportError =
  | "ROOM_NOT_FOUND"
  | "INVALID_SESSION"
  | "PLAYER_NOT_FOUND"
  | "CANNOT_REPORT_SELF"
  | "SOUND_NOT_IN_ROOM"
  | "ALREADY_REPORTED";

export type CreateReportResult =
  | { ok: true; report: Report }
  | { ok: false; code: CreateReportError };

export type ReportAction =
  | { action: "DISMISS" }
  | { action: "DELETE_CONTENT" }
  | { action: "SANCTION"; sanction: SanctionInput };

export type ResolveError =
  | "REPORT_NOT_FOUND"
  | "REPORT_ALREADY_HANDLED"
  | "NOTHING_TO_DELETE"
  | "TARGET_NOT_SANCTIONABLE"
  | SanctionError;

export type ResolveResult = { ok: true; report: Report } | { ok: false; code: ResolveError };

export type ReportFilters = PageQuery & { status?: ReportStatus };
