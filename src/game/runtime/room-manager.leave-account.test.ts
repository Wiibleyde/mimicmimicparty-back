import { expect, test } from "bun:test";
import { testRoomManager } from "./room-manager-fixtures";

test("leaveAccount retire le compte de toutes ses salles et garde les autres joueurs", () => {
  const rooms = testRoomManager();
  const account = { userId: "carole", avatarUrl: null };
  const first = rooms.create("Carole", undefined, { account });
  const second = rooms.create("Alice");
  const joined = rooms.join(second.room.code, "Carole", undefined, account);
  if (!joined.ok) throw new Error(joined.code);

  expect(rooms.leaveAccount("carole")).toEqual([first.playerId, joined.playerId]);
  expect(rooms.get(first.room.code)).toBeUndefined();
  expect(second.room.players.map((p) => p.nickname)).toEqual(["Alice"]);
  expect(rooms.leaveAccount("carole")).toEqual([]);
  rooms.leave(second.room.code, second.playerId);
});
