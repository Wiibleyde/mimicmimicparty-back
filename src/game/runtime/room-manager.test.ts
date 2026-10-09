import { describe, expect, test } from "bun:test";
import { createRoomManager } from "./room-manager";

const alice = { id: "1", nickname: "Alice" };
const bob = { id: "2", nickname: "Bob" };

describe("roomManager.create", () => {
  test("génère un code à 5 chiffres et fait du créateur l'hôte", () => {
    const room = createRoomManager().create(alice);
    expect(room.code).toMatch(/^\d{5}$/);
    expect(room).toMatchObject({ hostId: "1", capacity: 8, players: [alice] });
  });

  test("régénère le code s'il est déjà pris", () => {
    const codes = ["11111", "11111", "22222"];
    const rooms = createRoomManager(() => codes.shift() as string);
    expect(rooms.create(alice).code).toBe("11111");
    expect(rooms.create(bob).code).toBe("22222");
  });
});

describe("roomManager.join", () => {
  test("ajoute le joueur à la salle", () => {
    const rooms = createRoomManager();
    const { code } = rooms.create(alice);
    expect(rooms.join(code, bob)).toEqual({
      ok: true,
      room: { code, hostId: "1", capacity: 8, players: [alice, bob] },
    });
  });

  test("refuse un code inconnu", () => {
    const rooms = createRoomManager();
    expect(rooms.join("00000", bob)).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  test("refuse une salle pleine", () => {
    const rooms = createRoomManager();
    const { code } = rooms.create(alice, 1);
    expect(rooms.join(code, bob)).toEqual({ ok: false, code: "ROOM_FULL" });
  });

  test("refuse un pseudo déjà pris, sans tenir compte de la casse", () => {
    const rooms = createRoomManager();
    const { code } = rooms.create(alice);
    expect(rooms.join(code, { id: "2", nickname: "ALICE" })).toEqual({
      ok: false,
      code: "NICKNAME_TAKEN",
    });
  });

  test("libère le pseudo quand le joueur quitte", () => {
    const rooms = createRoomManager();
    const { code } = rooms.create(alice);
    rooms.join(code, bob);
    rooms.leave(code, "2");
    expect(rooms.join(code, { id: "3", nickname: "Bob" }).ok).toBe(true);
  });

  test("supprime la salle quand elle est vide", () => {
    const rooms = createRoomManager();
    const { code } = rooms.create(alice);
    rooms.leave(code, "1");
    expect(rooms.join(code, bob)).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });
});
