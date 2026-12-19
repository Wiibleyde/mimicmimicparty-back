import { describe, expect, test } from "bun:test";
import { createMemorySoundRepository } from "./memory-repository";
import { addSound, routes } from "./routes-fixtures";

describe("GET /sounds/{id}/playback.mp3", () => {
  test("sert le MP3 de lecture sans clé, avec un cache long", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const playback = await router.request(playbackUrl);
    expect(playback.status).toBe(200);
    expect(playback.headers.get("content-type")).toBe("audio/mpeg");
    expect(playback.headers.get("cache-control")).toContain("immutable");
    expect(playback.headers.get("accept-ranges")).toBe("bytes");
    expect(playback.headers.get("content-length")).toBe("3");
    expect((await playback.arrayBuffer()).byteLength).toBe(3);
  });

  test("sert un son personnel avec un cache privé et court", async () => {
    const repository = createMemorySoundRepository();
    const { res, router } = await addSound(routes(undefined, undefined, repository));
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    repository.findOwnerId = async () => crypto.randomUUID();
    const playback = await router.request(playbackUrl);
    expect(playback.status).toBe(200);
    expect(playback.headers.get("cache-control")).toBe("private, max-age=300");
  });

  test("sert une plage demandée par Range en 206", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const partial = await router.request(playbackUrl, { headers: { Range: "bytes=1-" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 1-2/3");
    expect(partial.headers.get("content-length")).toBe("2");
    expect((await partial.arrayBuffer()).byteLength).toBe(2);
  });

  test("répond 416 à une plage hors du fichier", async () => {
    const { res, router } = await addSound();
    const { playbackUrl } = (await res.json()) as { playbackUrl: string };
    const outside = await router.request(playbackUrl, { headers: { Range: "bytes=10-" } });
    expect(outside.status).toBe(416);
    expect(outside.headers.get("content-range")).toBe("bytes */3");
  });

  test("renvoie 404 SOUND_NOT_FOUND pour un son inconnu", async () => {
    const res = await routes().request(`/sounds/${crypto.randomUUID()}/playback.mp3`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "SOUND_NOT_FOUND" } });
  });

  test("refuse un id qui n'est pas un UUID", async () => {
    const res = await routes().request("/sounds/..%2F..%2Fsecret/playback.mp3");
    expect(res.status).toBe(400);
  });
});
