import { limits } from "../lib/limits";
import { logger } from "../lib/logger";
import { FfmpegError, withTempFile } from "./ffmpeg";
import type { ImageFormat, ImageProcessor } from "./image";
import { detectImageFormat } from "./image-format";

export type ImageError = "UNSUPPORTED_FORMAT" | "INVALID_IMAGE" | "IMAGE_DIMENSIONS_TOO_LARGE";

type SquareWebp = { ok: true; webp: ArrayBuffer } | { ok: false; code: ImageError };

const SIGNATURE_BYTES = 12;

async function convert(
  images: ImageProcessor,
  path: string,
  format: ImageFormat,
  size: number,
): Promise<SquareWebp> {
  const dimensions = await images.dimensions(path, format);
  if (!dimensions) return { ok: false, code: "INVALID_IMAGE" };
  if (Math.max(dimensions.width, dimensions.height) > limits.imageMaxDimension) {
    return { ok: false, code: "IMAGE_DIMENSIONS_TOO_LARGE" };
  }
  try {
    return { ok: true, webp: await images.toSquareWebp(path, format, size) };
  } catch (err) {
    if (!(err instanceof FfmpegError)) throw err;
    logger.warn({ err, format }, "Image conversion failed");
    return { ok: false, code: "INVALID_IMAGE" };
  }
}

/** Le format vient de la signature du fichier, jamais du Content-Type envoyé par le client. */
export async function toSquareWebpUpload(
  data: ArrayBuffer,
  images: ImageProcessor,
  size: number,
): Promise<SquareWebp> {
  const format = detectImageFormat(new Uint8Array(data.slice(0, SIGNATURE_BYTES)));
  if (!format) return { ok: false, code: "UNSUPPORTED_FORMAT" };
  return withTempFile(new Blob([data]), (path) => convert(images, path, format, size));
}
