import { FfmpegError } from "../infra/ffmpeg";
import type { ImageProcessor } from "../infra/image";

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

export function fakeImages(overrides: Partial<ImageProcessor> = {}): ImageProcessor {
  return {
    dimensions: async () => ({ width: 512, height: 512 }),
    toSquareWebp: async () => new TextEncoder().encode("RIFF....WEBP").buffer as ArrayBuffer,
    ...overrides,
  };
}

export const brokenImages = fakeImages({
  toSquareWebp: async () => {
    throw new FfmpegError("ffmpeg exited with 1");
  },
});
