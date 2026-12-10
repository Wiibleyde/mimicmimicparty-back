import type { TakeDemuxer } from "../../infra/audio";

export type UploadTakeError =
  | "ROOM_NOT_FOUND"
  | "INVALID_SESSION"
  | "ROUND_NOT_FOUND"
  | "INVALID_PHASE"
  | "UNSUPPORTED_FORMAT"
  | "TAKE_ALREADY_UPLOADED"
  | "INVALID_AUDIO"
  | "SERVER_BUSY"
  | "ACCOUNT_MUTED";

export type CheckTakeResult =
  | { ok: true; playerId: string }
  | {
      ok: false;
      code: Extract<
        UploadTakeError,
        "ROOM_NOT_FOUND" | "INVALID_SESSION" | "ROUND_NOT_FOUND" | "INVALID_PHASE"
      >;
    };

export type UploadTakeResult = { ok: true; url: string } | { ok: false; code: UploadTakeError };

export type TakeTarget = { code: string; roundId: string; sessionToken: string };

export type UploadTakeInput = TakeTarget & {
  contentType: string | undefined;
  read: () => Promise<ArrayBuffer>;
};

export type Transcode = (
  path: string,
  maxDurationMs: number,
  demuxer: TakeDemuxer,
) => Promise<ArrayBuffer>;
