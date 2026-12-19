import { describe, expect, test } from "bun:test";
import { runFfmpeg, withTempFile } from "./ffmpeg";
import { ffmpegImage } from "./image";

const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;
const hasWebpEncoder =
  hasFfmpeg &&
  Bun.spawnSync(["ffmpeg", "-v", "error", "-h", "encoder=libwebp"]).stdout.includes(
    "Encoder libwebp",
  );

async function testPng(width: number, height: number): Promise<Blob> {
  const png = await runFfmpeg([
    "ffmpeg",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `testsrc=size=${width}x${height}`,
    "-frames:v",
    "1",
    "-f",
    "image2pipe",
    "-c:v",
    "png",
    "pipe:1",
  ]);
  return new Blob([png]);
}

describe.skipIf(!hasFfmpeg)("ffmpegImage", () => {
  test("lit les dimensions d'un PNG", async () => {
    const png = await testPng(640, 360);
    expect(await withTempFile(png, (path) => ffmpegImage.dimensions(path, "png"))).toEqual({
      width: 640,
      height: 360,
    });
  });

  test("ne lit pas de dimensions dans un fichier qui n'est pas une image", async () => {
    const text = new Blob(["pas une image"]);
    expect(await withTempFile(text, (path) => ffmpegImage.dimensions(path, "png"))).toBeNull();
  });

  // En CI, un ffmpeg sans libwebp doit faire échouer le test, pas l'ignorer.
  test.skipIf(!hasWebpEncoder && !process.env.CI)(
    "recadre au carré et convertit en WebP",
    async () => {
      const png = await testPng(640, 360);
      const webp = await withTempFile(png, (path) => ffmpegImage.toSquareWebp(path, "png", 256));
      expect(new TextDecoder().decode(webp.slice(8, 12))).toBe("WEBP");
      const dimensions = await withTempFile(new Blob([webp]), (path) =>
        ffmpegImage.dimensions(path, "webp"),
      );
      expect(dimensions).toEqual({ width: 256, height: 256 });
    },
  );
});
