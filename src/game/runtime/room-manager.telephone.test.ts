import { describe, expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import { activePlayerId } from "../core/chain-selectors";
import type { GameMode } from "../core/types";
import { scoreTake } from "../scoring/take";
import type { Room } from "./room";
import { quickMode, reference, take, testRoomManager } from "./room-manager-fixtures";

const telephone: GameMode = {
  ...quickMode,
  id: "telephone",
  minPlayers: 3,
  durations: { ...quickMode.durations, imitatingMs: 60_000 },
};

function telephoneLobby(guests: string[]) {
  const rooms = testRoomManager({ telephone, loadingTimeoutMs: 60_000, startDelayMs: 0 });
  const { room, playerId: hostId } = rooms.create("Alice");
  for (const name of guests) {
    const guest = rooms.join(room.code, name);
    if (!guest.ok) throw new Error(guest.code);
    rooms.setLobbyReady(room.code, guest.playerId, true);
  }
  rooms.updateSettings(room.code, hostId, { mode: "telephone" });
  return { rooms, room, hostId };
}

const active = (room: Room) => activePlayerId(room.game) ?? "";

describe("mode Téléphone arabe", () => {
  test("le mode choisi dans le lobby est diffusé et devient le mode de la partie", () => {
    const { rooms, room, hostId } = telephoneLobby([]);
    const notified: Room[] = [];
    rooms.onSettingsChange((changed) => notified.push(changed));
    expect(room.settings).toEqual({
      packIds: [],
      mode: "telephone",
      voiceChatMode: "between_rounds",
    });
    expect(room.game.mode).toBe(telephone);

    rooms.updateSettings(room.code, hostId, { packIds: ["animals"] });
    expect(room.settings).toEqual({
      packIds: ["animals"],
      mode: "telephone",
      voiceChatMode: "between_rounds",
    });
    rooms.updateSettings(room.code, hostId, { mode: "telephone" });
    expect(notified).toHaveLength(1);
  });

  test("refuse de lancer une chaîne à moins de 3 joueurs", async () => {
    const { rooms, room, hostId } = telephoneLobby(["Bob"]);
    expect(await rooms.start(room.code, hostId)).toEqual({
      ok: false,
      code: "NOT_ENOUGH_PLAYERS",
      minPlayers: 3,
    });
    expect(room.game.phase).toBe("lobby");
  });

  test("seul le joueur actif soumet, scoré contre le maillon écouté et contre l'original", async () => {
    const { rooms, room, hostId } = telephoneLobby(["Bob", "Carol"]);
    await rooms.start(room.code, hostId);
    await waitFor(() => room.game.phase === "loading");
    const roundId = room.game.round?.id ?? "";
    const first = active(room);
    const other = room.players.map((p) => p.id).find((id) => id !== first) ?? "";

    rooms.ready(room.code, first, roundId);
    await waitFor(() => room.game.phase === "imitating");
    expect(rooms.submit(room.code, other, roundId, take)).toEqual({
      ok: false,
      code: "NOT_YOUR_TURN",
    });
    rooms.recordTakeAudio(room.code, roundId, first);
    expect(rooms.submit(room.code, first, roundId, reference)).toEqual({ ok: true });
    expect(room.game.phase).toBe("loading");
    const second = active(room);
    expect(second).not.toBe(first);

    rooms.ready(room.code, second, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.recordTakeAudio(room.code, roundId, second);
    rooms.submit(room.code, second, roundId, take);
    expect(room.game.round?.scores[second]).toEqual(scoreTake(reference, take));
    expect(room.game.round?.chain?.originalScores[second]).toEqual(scoreTake(reference, take));
    expect(room.game.round?.scores[first]).toEqual(scoreTake(reference, reference));

    const third = active(room);
    rooms.ready(room.code, third, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.submit(room.code, third, roundId, reference);
    expect(room.game.round?.scores[third]).toEqual(scoreTake(take, reference));
    expect(room.game.round?.chain?.originalScores[third]).toEqual(scoreTake(reference, reference));
    expect(room.game.phase).toBe("reveal");
    expect(room.game.round?.revealOrder).toEqual([first, second, third]);
  });

  test("sans audio stocké, le maillon suivant est jugé sur la dernière source écoutable", async () => {
    const { rooms, room, hostId } = telephoneLobby(["Bob", "Carol"]);
    await rooms.start(room.code, hostId);
    await waitFor(() => room.game.phase === "loading");
    const roundId = room.game.round?.id ?? "";
    const first = active(room);
    rooms.ready(room.code, first, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.submit(room.code, first, roundId, take);

    const second = active(room);
    rooms.ready(room.code, second, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.submit(room.code, second, roundId, reference);
    expect(room.game.round?.scores[second]).toEqual(scoreTake(reference, reference));
  });
});
