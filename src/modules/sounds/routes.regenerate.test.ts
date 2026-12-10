import { describe, expect, test } from "bun:test";
import { addSound, auth, routes, type Sound } from "./routes-fixtures";

const regenerate = (
  router: ReturnType<typeof routes>,
  id: string,
  headers: Record<string, string> = auth,
) => router.request(`/admin/sounds/${id}/features/regenerate`, { method: "POST", headers });

describe("POST /admin/sounds/{id}/features/regenerate", () => {
  test("recalcule les features d'un son", async () => {
    const { res, router } = await addSound();
    const { id } = (await res.json()) as Sound;
    const regenerated = await regenerate(router, id);
    expect(regenerated.status).toBe(200);
    expect(((await regenerated.json()) as Sound).id).toBe(id);
  });

  test("404 pour un son inconnu", async () => {
    const res = await regenerate(routes(), crypto.randomUUID());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "SOUND_NOT_FOUND" } });
  });

  test("401 sans identifiants", async () => {
    const res = await regenerate(routes(), crypto.randomUUID(), {});
    expect(res.status).toBe(401);
  });
});
