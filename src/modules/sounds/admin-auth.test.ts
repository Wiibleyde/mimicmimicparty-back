import { describe, expect, test } from "bun:test";
import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage } from "../../infra/storage";
import { createMemorySoundRepository } from "./memory-repository";
import { createSoundRoutes } from "./routes";
import { auth, KEY, routes } from "./routes-fixtures";
import { createSoundService } from "./service";

describe("clé admin", () => {
  test("répond 404 quand ADMIN_API_KEY n'est pas configurée", async () => {
    const router = createSoundRoutes({
      service: createSoundService({
        repository: createMemorySoundRepository(),
        storage: createMemoryStorage(),
        audio: {} as AudioProcessor,
      }),
      adminApiKey: () => undefined,
    });
    const res = await router.request("/admin/sounds", { headers: auth });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  test.each<Record<string, string>>([
    {},
    { Authorization: "Bearer mauvaise-cle" },
    { Authorization: KEY },
  ])("répond 401 avec l'en-tête %p", async (headers) => {
    const res = await routes().request("/admin/sounds", { headers });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  test("accepte le schéma bearer quelle que soit sa casse", async () => {
    const res = await routes().request("/admin/sounds", {
      headers: { Authorization: `bearer ${KEY}` },
    });
    expect(res.status).toBe(200);
  });
});
