import { describe, expect, test } from "bun:test";
import type { Room } from "./room";
import { testRoomManager } from "./room-manager-fixtures";

describe("roomManager.updateSettings : roue", () => {
  test("est désactivée par défaut, change avec l'hôte et ne notifie qu'un changement", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const notified: Room[] = [];
    rooms.onSettingsChange((changed) => notified.push(changed));
    expect(room.settings.wheel).toBe(false);

    expect(rooms.updateSettings(room.code, playerId, { wheel: true })).toEqual({ ok: true });
    rooms.updateSettings(room.code, playerId, { wheel: true });
    expect(room.settings).toEqual({ packIds: [], mode: "classic", wheel: true });
    expect(notified).toEqual([room]);

    rooms.updateSettings(room.code, playerId, { packIds: ["animals"] });
    expect(room.settings).toEqual({ packIds: ["animals"], mode: "classic", wheel: true });
  });

  test("est gardée quand on change de mode", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    rooms.updateSettings(room.code, playerId, { wheel: true });
    rooms.updateSettings(room.code, playerId, { mode: "telephone" });
    expect(room.settings).toEqual({ packIds: [], mode: "telephone", wheel: true });
  });

  test("refuse un invité", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    const guest = rooms.join(room.code, "Bob");
    if (!guest.ok) throw new Error(guest.code);
    expect(rooms.updateSettings(room.code, guest.playerId, { wheel: true })).toEqual({
      ok: false,
      code: "NOT_HOST",
    });
    expect(room.settings.wheel).toBe(false);
  });
});

describe("roomManager.start : roue", () => {
  test("sans la roue, la partie démarre en loading sans règle", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(room.game).toMatchObject({ phase: "loading", wheel: false, round: { rule: null } });
    rooms.leave(room.code, playerId);
  });

  test("avec la roue, la partie démarre en wheel avec une règle", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    rooms.updateSettings(room.code, playerId, { wheel: true });
    await rooms.start(room.code, playerId);
    expect(room.game.phase).toBe("wheel");
    expect(room.game.round?.rule).toBeString();
    rooms.leave(room.code, playerId);
  });
});
