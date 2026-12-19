import { describe, expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import { quickMode, take, testRoomManager } from "./room-manager-fixtures";

const voteMode = {
  ...quickMode,
  id: "public_vote" as const,
  minPlayers: 2,
  durations: { ...quickMode.durations, imitatingMs: 60_000, resultsMs: 60_000 },
};

async function votingRoom() {
  const rooms = testRoomManager({
    modes: { classic: quickMode, public_vote: voteMode },
    startDelayMs: 0,
  });
  const { room, playerId: hostId } = rooms.create("Alice");
  rooms.updateSettings(room.code, hostId, { mode: "public_vote" });
  const bob = rooms.join(room.code, "Bob");
  if (!bob.ok) throw new Error(bob.code);
  rooms.setLobbyReady(room.code, bob.playerId, true);
  await rooms.start(room.code, hostId);
  const roundId = room.game.round?.id ?? "";
  await waitFor(() => room.game.phase === "loading");
  for (const id of [hostId, bob.playerId]) rooms.ready(room.code, id, roundId);
  await waitFor(() => room.game.phase === "imitating");
  for (const id of [hostId, bob.playerId]) rooms.submit(room.code, id, roundId, take);
  while (room.game.phase === "reveal") rooms.next(room.code, hostId);
  return { rooms, room, hostId, bobId: bob.playerId, roundId };
}

describe("roomManager : contrôle du vote du public", () => {
  test("seul l'hôte ouvre et clôture, pour le round en cours", async () => {
    const { rooms, room, hostId, bobId, roundId } = await votingRoom();
    const { code } = room;
    expect(room.game.phase).toBe("voting");
    expect(rooms.closeVote(code, hostId)).toEqual({ ok: false, code: "INVALID_PHASE" });
    expect(rooms.openVote(code, bobId, roundId, 60_000)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(rooms.openVote(code, hostId, "other", 60_000)).toEqual({
      ok: false,
      code: "ROUND_NOT_FOUND",
    });
    expect(rooms.openVote(code, hostId, roundId, 60_000)).toEqual({ ok: true });
    expect(rooms.openVote(code, hostId, roundId, 60_000)).toEqual({
      ok: false,
      code: "INVALID_PHASE",
    });
    expect(rooms.closeVote(code, bobId)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(rooms.closeVote(code, hostId)).toEqual({ ok: true });
    expect(room.game.phase).toBe("results");
  });

  test("se clôture seul à la fin de la durée choisie", async () => {
    const { rooms, room, hostId, roundId } = await votingRoom();
    rooms.openVote(room.code, hostId, roundId, 10);
    await waitFor(() => room.game.phase === "results");
    expect(room.game.round?.vote?.status).toBe("closed");
  });
});
