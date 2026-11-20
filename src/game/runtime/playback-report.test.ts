import { describe, expect, test } from "bun:test";
import { testRoomManager } from "./room-manager-fixtures";

describe("roomManager.reportPlayback", () => {
  async function playingRoom() {
    const rooms = testRoomManager();
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await rooms.start(room.code, aliceId);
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
});
