import type { TakeDemuxer } from "../../infra/audio";

const TAKE_DEMUXERS: Record<string, TakeDemuxer> = {
  "audio/webm": "matroska",
  "audio/ogg": "ogg",
  "audio/mp4": "mov",
};

export const TAKE_CONTENT_TYPES = Object.keys(TAKE_DEMUXERS);

export function takeDemuxer(contentType: string | undefined): TakeDemuxer | undefined {
  const mediaType = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  return TAKE_DEMUXERS[mediaType];
}
