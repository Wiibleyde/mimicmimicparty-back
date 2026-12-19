import { describe, expect, test } from "bun:test";
import type { GameMode } from "../core/types";
import type { Room } from "./room";
import { quickMode, testRoomManager } from "./room-manager-fixtures";

const mysteryMode: GameMode = { ...quickMode, id: "mystery", rounds: 2 };

function lobby() {
  const rooms = testRoomManager({ modes: { classic: quickMode, mystery: mysteryMode } });
  const { room, playerId } = rooms.create("Alice");
  const notified: Room[] = [];
  rooms.onSettingsChange((changed) => notified.push(changed));
  return { rooms, room, playerId, notified };
}

describe("roomManager.updateSettings : mode de jeu", () => {
  test("bascule la partie sur le mode choisi, avec son nombre de rounds, et le diffuse", () => {
    const { rooms, room, playerId, notified } = lobby();

    expect(rooms.updateSettings(room.code, playerId, { mode: "mystery" })).toEqual({ ok: true });
    expect(room.settings).toEqual({
      packIds: [],
      mode: "mystery",
      voiceChatMode: "between_rounds",
    });
    expect(room.game).toMatchObject({ mode: mysteryMode, rounds: 2 });

    rooms.updateSettings(room.code, playerId, { mode: "mystery" });
    rooms.updateSettings(room.code, playerId, { packIds: ["animals"] });
    expect(room.game.mode).toBe(mysteryMode);
    expect(room.settings).toEqual({
      packIds: ["animals"],
      mode: "mystery",
      voiceChatMode: "between_rounds",
    });
    expect(notified).toEqual([room, room]);
  });

  test("refuse un mode annoncé mais pas encore jouable, sans rien changer", () => {
    const { rooms, room, playerId, notified } = lobby();
    const game = room.game;

    expect(rooms.updateSettings(room.code, playerId, { mode: "public_vote" })).toEqual({
      ok: false,
      code: "MODE_UNAVAILABLE",
    });
    expect(room.settings.mode).toBe("classic");
    expect(room.game).toBe(game);
    expect(notified).toEqual([]);
  });

  test("garde le mode choisi pour la partie lancée", async () => {
    const { rooms, room, playerId } = lobby();
    rooms.updateSettings(room.code, playerId, { mode: "mystery" });

    await rooms.start(room.code, playerId);

    expect(room.game).toMatchObject({ mode: mysteryMode, rounds: 2 });
  });
});
