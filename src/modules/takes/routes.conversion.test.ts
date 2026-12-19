import { describe, expect, test } from "bun:test";
import { ffmpegAudio, transcodeTake } from "../../infra/audio";
import { withTempFile } from "../../infra/ffmpeg";
import { hasFfmpeg, imitating, submitAll, takePath, upload } from "./routes-fixtures";

describe.skipIf(!hasFfmpeg)("conversion réelle", () => {
  test("convertit un enregistrement webm/opus en MP3 mono", async () => {
    const webm = await withTempFile(new Blob([]), async (path) => {
      const output = `${path}.webm`;
      Bun.spawnSync([
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "libopus",
        output,
      ]);
      return Bun.file(output).arrayBuffer();
    });
    const ctx = await imitating({ transcode: transcodeTake });
    expect((await upload(ctx, { body: webm })).status).toBe(201);
    expect((await upload(ctx, { body: webm, token: ctx.guest.sessionToken })).status).toBe(201);
    submitAll(ctx);
    const url = ctx.service.revealedTakeUrl(ctx.room);
    expect(url).toBe(takePath(ctx, ctx.room.game.round?.revealOrder[0] ?? ""));
    const mp3 = await (await ctx.router.request(url ?? "")).arrayBuffer();
    const probe = await withTempFile(new Blob([mp3]), (path) => ffmpegAudio.probe(path));
    expect(probe?.format).toBe("mp3");
    expect(Math.abs((probe?.durationMs ?? 0) - 1000)).toBeLessThan(150);
  });

  test("refuse en 422 un fichier qui ne correspond pas au Content-Type", async () => {
    const ctx = await imitating({ transcode: transcodeTake });
    const res = await upload(ctx, {
      type: "audio/ogg",
      body: new TextEncoder().encode("pas un son"),
    });
    expect(res.status).toBe(422);
  });
});
