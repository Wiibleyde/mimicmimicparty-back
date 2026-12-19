import { expect, test } from "bun:test";
import { errorCode, imitating, upload } from "./routes-fixtures";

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

test("refuse la prise si la salle ferme pendant la lecture du compte, sans rien convertir", async () => {
  let closeRoom = () => {};
  let converted = false;
  const ctx = await imitating({
    account,
    isMuted: async () => {
      closeRoom();
      return false;
    },
    transcode: async () => {
      converted = true;
      return new ArrayBuffer(4);
    },
  });
  closeRoom = () => {
    for (const { playerId } of [...ctx.guests, ctx.host]) ctx.rooms.leave(ctx.room.code, playerId);
  };
  const res = await upload(ctx);
  expect(res.status).toBe(404);
  expect(await errorCode(res)).toBe("ROOM_NOT_FOUND");
  expect(converted).toBe(false);
  expect(ctx.service.recording(ctx.room.code, ctx.roundId, ctx.host.playerId)).toBeUndefined();
});
