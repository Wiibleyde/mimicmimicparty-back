import { describe, expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import type { GameMode } from "../core/types";
import { catalog, quickMode, take, testRoomManager } from "./room-manager-fixtures";

const mystery: GameMode = {
  ...quickMode,
  id: "mystery",
  minPlayers: 3,
  uniqueSounds: true,
  durations: { ...quickMode.durations, imitatingMs: 60_000 },
  mystery: {
    guessingMs: 60_000,
    choiceCount: 2,
    guesserMaxPoints: 100,
    guesserMinPoints: 50,
    imitatorMaxPoints: 100,
  },
};
const sounds = ["s1", "s2", "s3", "s4", "s5"];

function mysteryLobby(pool = sounds) {
  const rooms = testRoomManager({
    soundCatalog: { ...catalog, soundPool: async () => ({ ok: true, soundIds: pool }) },
    modes: { classic: quickMode, mystery },
    loadingTimeoutMs: 60_000,
    startDelayMs: 0,
    random: Math.random,
  });
  const { room, playerId: hostId } = rooms.create("Alice");
  const guestIds = ["Bob", "Carol"].map((name) => {
    const guest = rooms.join(room.code, name);
    if (!guest.ok) throw new Error(guest.code);
    rooms.setLobbyReady(room.code, guest.playerId, true);
    return guest.playerId;
  });
  rooms.updateSettings(room.code, hostId, { mode: "mystery" });
  return { rooms, room, hostId, guestIds };
}

describe("mode Son mystère", () => {
  test("joue une manche par joueur, chacun imite à son tour", async () => {
    const { rooms, room, hostId, guestIds } = mysteryLobby();

    expect(await rooms.start(room.code, hostId, { rounds: 7 })).toMatchObject({ ok: true });

    const { game } = room;
    expect(game.rounds).toBe(3);
    expect(game.mystery?.order).toEqual([hostId, ...guestIds]);
    game.mystery?.choices.forEach((question, index) => {
      expect(question).toHaveLength(2);
      expect(question).toContain(game.soundIds[index] as string);
    });
    expect([...room.soundNames.keys()].sort()).toEqual(
      [...new Set(game.mystery?.choices.flat())].sort(),
    );
    expect(game.round?.mystery?.imitatorId).toBe(hostId);
  });

  test("refuse un catalogue sans assez de sons pour les leurres", async () => {
    const { rooms, room, hostId } = mysteryLobby(sounds.slice(0, 3));
    expect(await rooms.start(room.code, hostId)).toEqual({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      available: 3,
      required: 4,
    });
  });

  test("seul l'imitateur soumet, puis seuls les devineurs répondent, une fois", async () => {
    const { rooms, room, hostId, guestIds } = mysteryLobby();
    const [bobId = "", carolId = ""] = guestIds;
    await rooms.start(room.code, hostId);
    await waitFor(() => room.game.phase === "loading");
    const roundId = room.game.round?.id ?? "";
    rooms.ready(room.code, hostId, roundId);
    await waitFor(() => room.game.phase === "imitating");

    expect(rooms.submit(room.code, bobId, roundId, take)).toEqual({
      ok: false,
      code: "NOT_YOUR_TURN",
    });
    expect(rooms.guess(room.code, bobId, roundId, 0)).toEqual({
      ok: false,
      code: "INVALID_PHASE",
    });
    rooms.recordTakeAudio(room.code, roundId, hostId);
    rooms.submit(room.code, hostId, roundId, take);
    expect(room.game.phase).toBe("guessing");

    expect(rooms.guess(room.code, hostId, roundId, 0)).toEqual({
      ok: false,
      code: "INVALID_GUESS",
    });
    expect(rooms.guess(room.code, bobId, roundId, 2)).toEqual({
      ok: false,
      code: "INVALID_GUESS",
    });
    expect(rooms.guess(room.code, bobId, "other", 0)).toEqual({
      ok: false,
      code: "ROUND_NOT_FOUND",
    });
    expect(rooms.guess(room.code, bobId, roundId, 0)).toEqual({ ok: true });
    expect(rooms.guess(room.code, bobId, roundId, 1)).toEqual({
      ok: false,
      code: "INVALID_GUESS",
    });
    rooms.guess(room.code, carolId, roundId, 1);
    expect(room.game.phase).toBe("results");
    expect(Object.keys(room.game.roundTotals[0] ?? {}).sort()).toEqual(
      [hostId, bobId, carolId].sort(),
    );
  });

  test("sans audio stocké, l'imitation termine le round sans devinette", async () => {
    const { rooms, room, hostId } = mysteryLobby();
    await rooms.start(room.code, hostId);
    await waitFor(() => room.game.phase === "loading");
    const roundId = room.game.round?.id ?? "";
    rooms.ready(room.code, hostId, roundId);
    await waitFor(() => room.game.phase === "imitating");

    rooms.submit(room.code, hostId, roundId, take);

    expect(room.game.phase).toBe("results");
  });
});
