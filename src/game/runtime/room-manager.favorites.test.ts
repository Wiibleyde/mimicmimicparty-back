import { expect, test } from "bun:test";
import { revealingRoom } from "./room-manager-fixtures";

test("favorite enregistre un coup de cœur pendant le reveal et refuse les autres cas", async () => {
  const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
  const roundId = room.game.round?.id ?? "";
  const [first = "", second = ""] = room.game.round?.revealOrder ?? [];
  const voter = first === aliceId ? bobId : aliceId;

  expect(rooms.favorite(room.code, voter, "autre-round", first)).toEqual({
    ok: false,
    code: "ROUND_NOT_FOUND",
  });
  expect(rooms.favorite(room.code, first, roundId, first)).toEqual({
    ok: false,
    code: "INVALID_FAVORITE",
  });
  expect(rooms.favorite(room.code, first, roundId, second)).toEqual({
    ok: false,
    code: "INVALID_FAVORITE",
  });
  expect(rooms.favorite(room.code, voter, roundId, first)).toEqual({ ok: true });
  expect(room.game.round?.favorites).toEqual(new Map([[voter, first]]));

  rooms.next(room.code, aliceId);
  rooms.next(room.code, aliceId);
  expect(room.game.phase).toBe("results");
  expect(rooms.favorite(room.code, voter, roundId, first)).toEqual({
    ok: false,
    code: "INVALID_PHASE",
  });
  expect(room.game.roundFavorites).toEqual([{ [first]: 1 }]);
  rooms.leave(room.code, bobId);
  rooms.leave(room.code, aliceId);
});
