import { afterEach, describe, expect, test } from "bun:test";
import { app } from "../../http/app";
import { env } from "../../lib/env";
import { limits } from "../../lib/limits";
import { auth, form, KEY } from "./routes-fixtures";

describe("app", () => {
  const original = env.adminApiKey;
  afterEach(() => {
    env.adminApiKey = original;
  });

  test("ne lit pas le corps d'un ajout sans clé valide", async () => {
    env.adminApiKey = KEY;
    const res = await app.request("/admin/sounds", {
      method: "POST",
      body: form({
        file: new Blob([new Uint8Array(limits.soundMaxBytes + 128 * 1024)]),
        name: "Chat",
      }),
    });
    expect(res.status).toBe(401);
  });

  test("applique la limite globale à une variante du chemin d'ajout", async () => {
    env.adminApiKey = KEY;
    const res = await app.request("/admin/sounds/", {
      method: "POST",
      headers: auth,
      body: form({ file: new Blob([new Uint8Array(32 * 1024)]), name: "Chat" }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });

  test("vérifie la session avant de lire le corps d'un son personnel", async () => {
    const res = await app.request("/me/sounds", {
      method: "POST",
      body: form({ file: new Blob([new Uint8Array(64 * 1024)]), name: "Mon rire" }),
    });
    expect(res.status).toBe(401);
  });

  test("autorise la lecture des sons depuis une autre origine (CORP)", async () => {
    const sound = await app.request("/sounds/pas-un-uuid/playback.mp3");
    expect(sound.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    const api = await app.request("/health");
    expect(api.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  test("garde la limite globale de 16 Kio sur les autres routes admin", async () => {
    env.adminApiKey = KEY;
    const res = await app.request(`/admin/sounds/${crypto.randomUUID()}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "a".repeat(limits.bodyMaxBytes) }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });
});
