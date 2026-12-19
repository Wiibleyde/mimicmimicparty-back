import { describe, expect, test } from "bun:test";
import { quickMode, startGame, testRoomManager } from "./room-manager-fixtures";

describe("roomManager.reportPlayback", () => {
  async function playingRoom() {
    const rooms = testRoomManager();
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await startGame(rooms, room, aliceId);
    const roundId = room.game.round?.id ?? "";
    return { rooms, room, roundId, aliceId, bobId: bob.playerId };
  }

  test("refuse une mesure avant le démarrage du round ou pour un autre round", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await playingRoom();
    const refused = { ok: false, code: "ROUND_NOT_FOUND" } as const;
    expect(rooms.reportPlayback(room.code, aliceId, roundId, 0)).toEqual(refused);
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    expect(rooms.reportPlayback(room.code, aliceId, "nope", 0)).toEqual(refused);
    expect(rooms.reportPlayback("00000", aliceId, roundId, 0)).toEqual(refused);
  });

  test("refuse une mesure pendant la roue, qui a pourtant un startAt", async () => {
    const rooms = testRoomManager({
      mode: { ...quickMode, durations: { ...quickMode.durations, wheelMs: 60_000 } },
    });
    const { room, playerId } = rooms.create("Alice");
    rooms.updateSettings(room.code, playerId, { wheel: true });
    await rooms.start(room.code, playerId);
    const round = room.game.round;
    expect(room.game.phase).toBe("wheel");
    expect(round?.startAt).toBeNumber();
    expect(rooms.reportPlayback(room.code, playerId, round?.id ?? "", 0)).toEqual({
      ok: false,
      code: "ROUND_NOT_FOUND",
    });
    expect(room.playback).toBeUndefined();
    rooms.leave(room.code, playerId);
  });

  test("calcule l'écart de chaque joueur à startAt et l'écart entre joueurs", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await playingRoom();
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    const startAt = room.game.round?.startAt ?? 0;

    const first = rooms.reportPlayback(room.code, aliceId, roundId, startAt + 12);
    expect(first).toMatchObject({ ok: true, report: { spreadMs: 0 } });

    const second = rooms.reportPlayback(room.code, bobId, roundId, startAt - 8);
    expect(second).toEqual({
      ok: true,
      room,
      report: {
        roundId,
        startAt,
        players: [
          { playerId: aliceId, deltaMs: 12 },
          { playerId: bobId, deltaMs: -8 },
        ],
        spreadMs: 20,
      },
    });
  });

  test("repart de zéro à chaque nouvelle écoute du même round (maillons du Téléphone sans fil)", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await playingRoom();
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    const round = room.game.round;
    if (!round?.startAt) throw new Error("round non démarré");
    rooms.reportPlayback(room.code, aliceId, roundId, round.startAt);

    const startAt = round.startAt + 30_000;
    room.game = { ...room.game, round: { ...round, startAt } };
    expect(rooms.reportPlayback(room.code, bobId, roundId, startAt + 5)).toMatchObject({
      ok: true,
      report: { startAt, players: [{ playerId: bobId, deltaMs: 5 }], spreadMs: 0 },
    });
  });
});
