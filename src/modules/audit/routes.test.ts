import { expect, test } from "bun:test";
import { adminSetup, keyHeaders } from "../admin/admin-fixtures";
import { createAuditRoutes } from "./routes";

async function setup() {
  const admin = await adminSetup();
  const scriptActor = { userId: null, role: "ADMIN" as const };
  await admin.audit.record(scriptActor, "sound.create", { type: "sound", id: "s1" });
  await admin.audit.record(
    { userId: admin.admin.id, role: "ADMIN" },
    "pack.create",
    { type: "pack", id: "p1" },
    { name: "Animaux" },
  );
  return { ...admin, router: createAuditRoutes({ audit: admin.audit, auth: admin.auth }) };
}

test("liste le journal du plus récent au plus ancien, filtré par action", async () => {
  const { router, admin } = await setup();
  const all = await router.request("/admin/audit", { headers: admin.headers });
  expect(await all.json()).toMatchObject({
    total: 2,
    items: [
      { action: "pack.create", actorId: admin.id, details: { name: "Animaux" } },
      { actorId: null },
    ],
  });
  const filtered = await router.request("/admin/audit?action=sound.create", {
    headers: keyHeaders,
  });
  expect(await filtered.json()).toMatchObject({ total: 1, items: [{ targetId: "s1" }] });
});

test("réserve le journal aux admins", async () => {
  const { router, moderator } = await setup();
  expect((await router.request("/admin/audit", { headers: moderator.headers })).status).toBe(403);
});
