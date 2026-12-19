import { describe, expect, test } from "bun:test";
import { limits } from "../../lib/limits";
import { testRoomManager } from "./room-manager-fixtures";
import { connectedSpectators } from "./spectator-membership";

function watchableRoom() {
  const rooms = testRoomManager();
  const { room, playerId } = rooms.create("Alice");
  rooms.updateSettings(room.code, playerId, { mode: "public_vote" });
  const watch = (nickname?: string) => {
    const watched = rooms.watch(room.code, nickname);
    if (!watched.ok) throw new Error(watched.code);
    return watched;
  };
  return { rooms, room, playerId, watch };
}

describe("roomManager : spectateurs", () => {
  test("refuse une salle inconnue ou dans un autre mode", () => {
    const { rooms, room, playerId } = watchableRoom();
    expect(rooms.watch("00000")).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
    rooms.updateSettings(room.code, playerId, { mode: "classic" });
    expect(rooms.watch(room.code)).toEqual({ ok: false, code: "NOT_WATCHABLE" });
  });

  test("ne prend pas de place de joueur, pseudo facultatif", () => {
    const { rooms, room, watch } = watchableRoom();
    expect(watch("Zoé").spectator.nickname).toBe("Zoé");
    const { sessionToken } = watch();
    expect(rooms.connectSpectator(room.code, sessionToken)?.nickname).toBeNull();
    expect(room.players).toHaveLength(1);
    expect(connectedSpectators(room)).toBe(1);
  });

  test("salle comble : oublie la plus ancienne session déconnectée, sinon refuse", () => {
    const { rooms, room, watch } = watchableRoom();
    const sessions = Array.from({ length: limits.spectatorsMax }, () => watch().sessionToken);
    const [oldest = "", second = ""] = sessions;
    rooms.connectSpectator(room.code, oldest);

    const { sessionToken: latest } = watch();
    expect(room.spectators.has(oldest)).toBe(true);
    expect(room.spectators.has(second)).toBe(false);

    for (const token of [...sessions, latest]) rooms.connectSpectator(room.code, token);
    expect(connectedSpectators(room)).toBe(limits.spectatorsMax);
    expect(rooms.watch(room.code)).toEqual({ ok: false, code: "SPECTATORS_FULL" });
  });
});
