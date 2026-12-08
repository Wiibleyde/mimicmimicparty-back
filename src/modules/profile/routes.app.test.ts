import { expect, test } from "bun:test";
import { app } from "../../http/app";

test("sert les avatars avec Cross-Origin-Resource-Policy cross-origin, pour <img> en dev", async () => {
  const avatar = await app.request("/avatars/pas-un-avatar.webp");
  expect(avatar.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  const api = await app.request("/auth/me");
  expect(api.headers.get("cross-origin-resource-policy")).toBe("same-origin");
});
