import { expect, test } from "bun:test";
import { app } from "../../http/app";

const id = "00000000-0000-4000-8000-000000000001";

test.each([
  ["GET", "/admin/sounds"],
  ["GET", `/admin/sounds/${id}/features`],
  ["POST", `/admin/sounds/${id}/features/regenerate`],
  ["GET", `/admin/packs/${id}`],
  ["GET", `/admin/submissions/${id}/audio`],
  ["GET", `/admin/reports/${id}/audio`],
  ["PATCH", `/admin/sounds/${id}`],
  ["GET", "/admin/packs"],
  ["POST", "/admin/packs"],
  ["PUT", `/admin/packs/${id}/sounds`],
  ["DELETE", `/admin/packs/${id}`],
  ["GET", "/admin/submissions"],
  ["POST", `/admin/submissions/${id}/accept`],
  ["GET", "/admin/reports"],
  ["POST", `/admin/reports/${id}/resolve`],
  ["GET", "/admin/users"],
  ["POST", `/admin/users/${id}/sanctions`],
  ["DELETE", `/admin/users/${id}/restrictions`],
  ["GET", "/admin/audit"],
])("%s %s exige une authentification admin", async (method, path) => {
  const res = await app.request(path, { method });
  expect(res.status).toBe(401);
  expect(await res.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
});
