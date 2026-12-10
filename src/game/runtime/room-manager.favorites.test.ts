import { expect, test } from "bun:test";
import { revealingRoom } from "./room-manager-fixtures";

test("favorite enregistre un coup de cœur pendant le reveal et refuse les autres cas", async () => {
  const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
  const roundId = room.game.round?.id ?? "";
  const [first = "", second = ""] = room.game.round?.revealOrder ?? [];
  const voter = first === aliceId ? bobId : aliceId;

  expect(rooms.favorite(room.code, voter, "autre-round", first)).toEqual({
    ok: false,
    reason: "UNKNOWN_ROUND",
  });
  expect(rooms.favorite(room.code, first, roundId, first)).toEqual({
    ok: false,
    reason: "INVALID_TARGET",
  });
  expect(rooms.favorite(room.code, first, roundId, second)).toEqual({
    ok: false,
    reason: "INVALID_TARGET",
  });
  expect(rooms.favorite(room.code, voter, roundId, first)).toEqual({ ok: true });
  expect(room.game.round?.favorites).toEqual(new Map([[voter, first]]));

  rooms.next(room.code, aliceId);
  rooms.next(room.code, aliceId);
  expect(room.game.phase).toBe("results");
  expect(rooms.favorite(room.code, voter, roundId, first)).toEqual({
    ok: false,
    reason: "VOTE_CLOSED",
  });
  expect(room.game.roundFavorites).toEqual([{ [first]: 1 }]);
  rooms.leave(room.code, bobId);
  rooms.leave(room.code, aliceId);
});

test("favorite enregistre le vote du plus drôle en funny_vote et refuse un vote pour soi", async () => {
  const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0, {
    resultsMs: 60_000,
    funnyVoteMs: 60_000,
  });
  const roundId = room.game.round?.id ?? "";
  rooms.next(room.code, aliceId);
  rooms.next(room.code, aliceId);
  expect(room.game.phase).toBe("results");
  rooms.next(room.code, aliceId);
  expect(room.game.phase).toBe("funny_vote");

  expect(rooms.favorite(room.code, aliceId, roundId, aliceId)).toEqual({
    ok: false,
    reason: "INVALID_FUNNY_TARGET",
  });
  expect(rooms.favorite(room.code, aliceId, roundId, bobId)).toEqual({ ok: true });
  expect(room.game.phase).toBe("funny_vote");
  expect(rooms.favorite(room.code, bobId, roundId, aliceId)).toEqual({ ok: true });
  expect(room.game.phase).toBe("finished");
  expect(room.game.titles).toEqual([{ id: "funniest", playerIds: [aliceId, bobId] }]);
  rooms.leave(room.code, bobId);
  rooms.leave(room.code, aliceId);
});
