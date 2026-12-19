import { describe, expect, test } from "bun:test";
import { createRouter } from "../../http/router";
import { testAccounts } from "../../testing/account-fixtures";
import { adminActor, adminAuth } from "./admin-auth";
import { ADMIN_KEY, adminSetup, keyHeaders } from "./admin-fixtures";
import type { Permission } from "./permissions";

async function guarded(
  permission: Permission,
  adminApiKey = () => ADMIN_KEY as string | undefined,
) {
  const setup = await adminSetup();
  const router = createRouter();
  router.use("/admin/test/*", ...adminAuth(permission, { ...setup.auth, adminApiKey }));
  router.get("/admin/test", (c) => c.json(adminActor(c)));
  return {
    setup,
    request: (headers: Record<string, string> = {}) => router.request("/admin/test", { headers }),
  };
}

describe("adminAuth", () => {
  test("répond 401 UNAUTHENTICATED sans session ni clé", async () => {
    const res = await (await guarded("moderation")).request();
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
  });

  test("répond 403 FORBIDDEN quand le rôle n'a pas la permission", async () => {
    const { setup, request } = await guarded("sounds");
    for (const headers of [setup.player.headers, setup.moderator.headers]) {
      const res = await request(headers);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
    }
  });

  test("laisse passer un modérateur sur la modération, avec son compte comme acteur", async () => {
    const { setup, request } = await guarded("moderation");
    const res = await request(setup.moderator.headers);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: setup.moderator.id, role: "MODERATOR" });
  });

  test("accepte la clé admin, sans compte, quelle que soit la casse du schéma", async () => {
    const res = await (await guarded("audit")).request({ Authorization: `bearer ${ADMIN_KEY}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: null, role: "ADMIN" });
  });

  test.each<Record<string, string>>([
    { Authorization: "Bearer mauvaise-cle" },
    { Authorization: ADMIN_KEY },
  ])("répond 401 UNAUTHORIZED avec l'en-tête %p", async (headers) => {
    const res = await (await guarded("sounds")).request(headers);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  test("refuse toute clé quand ADMIN_API_KEY n'est pas configurée", async () => {
    const res = await (await guarded("sounds", () => undefined)).request(keyHeaders);
    expect(res.status).toBe(401);
  });

  test("refuse une session expirée ou bannie", async () => {
    const accounts = testAccounts();
    const router = createRouter();
    router.use(
      "/admin/*",
      ...adminAuth("audit", { adminApiKey: () => ADMIN_KEY, accounts: accounts.service }),
    );
    router.get("/admin/x", (c) => c.text("ok"));
    const res = await router.request("/admin/x", { headers: { Cookie: "mmp_session=inconnu" } });
    expect(res.status).toBe(401);
  });
});
