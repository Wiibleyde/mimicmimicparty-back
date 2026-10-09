import { describe, expect, test } from "bun:test";
import { createRoomManager } from "./room-manager";

describe("roomManager.join", () => {
  test("ajoute le joueur à la salle, code insensible à la casse", () => {
    const rooms = createRoomManager();
    rooms.create("ABCD");
    const result = rooms.join("abcd", { id: "1", nickname: "Alice" });
    expect(result).toEqual({
      ok: true,
      room: { code: "ABCD", capacity: 8, players: [{ id: "1", nickname: "Alice" }] },
    });
  });

  test("refuse un code inconnu", () => {
    const rooms = createRoomManager();
    expect(rooms.join("NOPE", { id: "1", nickname: "Alice" })).toEqual({
      ok: false,
      code: "ROOM_NOT_FOUND",
    });
  });

  test("refuse une salle pleine", () => {
    const rooms = createRoomManager();
    rooms.create("ABCD", 1);
    rooms.join("ABCD", { id: "1", nickname: "Alice" });
    expect(rooms.join("ABCD", { id: "2", nickname: "Bob" })).toEqual({
      ok: false,
      code: "ROOM_FULL",
    });
  });

  test("refuse un pseudo déjà pris, sans tenir compte de la casse", () => {
    const rooms = createRoomManager();
    rooms.create("ABCD");
    rooms.join("ABCD", { id: "1", nickname: "Alice" });
    expect(rooms.join("ABCD", { id: "2", nickname: "ALICE" })).toEqual({
      ok: false,
      code: "NICKNAME_TAKEN",
    });
  });

  test("libère le pseudo quand le joueur quitte", () => {
    const rooms = createRoomManager();
    rooms.create("ABCD");
    rooms.join("ABCD", { id: "1", nickname: "Alice" });
    rooms.leave("ABCD", "1");
    expect(rooms.join("ABCD", { id: "2", nickname: "Alice" }).ok).toBe(true);
  });
});
