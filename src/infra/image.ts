import { FfmpegError, localInput, runFfmpeg } from "./ffmpeg";

export type ImageFormat = "png" | "jpeg" | "webp";

type Dimensions = { width: number; height: number };

export interface ImageProcessor {
  dimensions(path: string, format: ImageFormat): Promise<Dimensions | null>;
  toSquareWebp(path: string, format: ImageFormat, size: number): Promise<ArrayBuffer>;
}

const DEMUXERS: Record<ImageFormat, string> = {
  png: "png_pipe",
  jpeg: "jpeg_pipe",
  webp: "webp_pipe",
};

const WEBP_QUALITY = "80";

/** Démuxeur imposé d'après la signature du fichier : pas de détection par ffmpeg sur un fichier envoyé par un joueur. */
export const ffmpegImage: ImageProcessor = {
  async dimensions(path, format) {
    try {
      const output = await runFfmpeg([
        "ffprobe",
        "-v",
        "error",
        "-f",
        DEMUXERS[format],
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        ...localInput(path),
      ]);
      const { streams } = JSON.parse(new TextDecoder().decode(output)) as {
        streams?: { width?: number; height?: number }[];
      };
      const [stream] = streams ?? [];
      if (!stream?.width || !stream.height) return null;
      return { width: stream.width, height: stream.height };
    } catch (err) {
      if (err instanceof FfmpegError) return null;
      throw err;
    }
  },

  toSquareWebp(path, format, size) {
    return runFfmpeg([
      "ffmpeg",
      "-v",
      "error",
      "-threads",
      "1",
      "-f",
      DEMUXERS[format],
      ...localInput(path),
      "-frames:v",
      "1",
      "-vf",
      `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size}`,
      "-c:v",
      "libwebp",
      "-quality",
      WEBP_QUALITY,
      "-threads",
      "1",
      "-f",
      "webp",
      "pipe:1",
    ]);
  },
};
