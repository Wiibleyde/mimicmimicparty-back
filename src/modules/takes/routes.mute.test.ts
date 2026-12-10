import { expect, test } from "bun:test";
import { imitating, upload } from "./routes-fixtures";

const account = { userId: "00000000-0000-4000-8000-0000000000aa", avatarUrl: null };

test("refuse la prise d'un compte rendu muet en 403 ACCOUNT_MUTED", async () => {
  const ctx = await imitating({ account, isMuted: async (userId) => userId === account.userId });
  const res = await upload(ctx);
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: "ACCOUNT_MUTED" } });
  ctx.rooms.leave(ctx.room.code, ctx.host.playerId);
});

test("accepte la prise d'un compte qui n'est pas muet", async () => {
  const ctx = await imitating({ account, isMuted: async () => false });
  expect((await upload(ctx)).status).toBe(201);
  ctx.rooms.leave(ctx.room.code, ctx.host.playerId);
});
