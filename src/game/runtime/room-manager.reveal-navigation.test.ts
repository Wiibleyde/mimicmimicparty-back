import { describe, expect, test } from "bun:test";
import { revealingRoom } from "./room-manager-fixtures";

describe("revealPlayer", () => {
  test("l'hôte revient sur un joueur déjà révélé, les autres sont refusés", async () => {
    const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
    const [first = "", second = ""] = room.game.round?.revealOrder ?? [];
    expect(rooms.revealPlayer(room.code, bobId, first)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(rooms.revealPlayer(room.code, aliceId, "inconnu")).toEqual({
      ok: false,
      code: "INVALID_REVEAL_TARGET",
    });

    expect(rooms.next(room.code, aliceId)).toEqual({ ok: true });
    expect(room.game.round).toMatchObject({ revealIndex: 1, maxRevealIndex: 1 });
    expect(rooms.revealPlayer(room.code, aliceId, first)).toEqual({ ok: true });
    expect(room.game.round).toMatchObject({ revealIndex: 0, maxRevealIndex: 1 });
    expect(rooms.revealPlayer(room.code, aliceId, second)).toEqual({ ok: true });
    expect(room.game.round).toMatchObject({ revealIndex: 1 });

    rooms.next(room.code, aliceId);
    expect(room.game.phase).toBe("results");
    expect(rooms.revealPlayer(room.code, aliceId, first)).toEqual({
      ok: false,
      code: "INVALID_PHASE",
    });
    rooms.leave(room.code, bobId);
    rooms.leave(room.code, aliceId);
  });

  test("refuse de revenir sur un joueur révélé qui est parti", async () => {
    const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
    expect(room.game.round?.revealOrder).toEqual([bobId, aliceId]);
    rooms.next(room.code, aliceId);
    rooms.leave(room.code, bobId);
    expect(room.game.round?.revealOrder).toEqual([bobId, aliceId]);
    expect(rooms.revealPlayer(room.code, aliceId, bobId)).toEqual({
      ok: false,
      code: "INVALID_REVEAL_TARGET",
    });
    rooms.leave(room.code, aliceId);
  });
});
