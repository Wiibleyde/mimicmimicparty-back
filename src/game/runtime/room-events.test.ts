import { expect, spyOn, test } from "bun:test";
import { errorReporter } from "../../infra/sentry";
import { createRoomEvents } from "./room-events";
import { testRoomManager } from "./room-manager-fixtures";

const fail = () => {
  throw new Error("listener failed");
};

test("un abonné en erreur est signalé, sans bloquer l'émetteur ni les autres abonnés", () => {
  const capture = spyOn(errorReporter, "capture").mockImplementation(() => {});
  const { room } = testRoomManager().create("Alice");
  const { subscribe, emit } = createRoomEvents();
  const called: string[] = [];

  subscribe.onPlayersChange(fail);
  subscribe.onPlayersChange(() => called.push("players"));
  subscribe.onSettingsChange(fail);
  subscribe.onSettingsChange(() => called.push("settings"));
  subscribe.onConnectionChange(fail);
  subscribe.onConnectionChange((_room, id, connected) => called.push(`${id}:${connected}`));
  subscribe.onRoomClosed(fail);
  subscribe.onRoomClosed((code) => called.push(code));

  try {
    emit.playersChanged(room);
    emit.settingsChanged(room);
    emit.connectionChanged(room, "alice", false);
    emit.roomClosed("12345");

    expect(called).toEqual(["players", "settings", "alice:false", "12345"]);
    const tags = { roomCode: room.code, phase: "lobby" };
    expect(capture.mock.calls.map(([, sent]) => sent)).toEqual([
      tags,
      tags,
      tags,
      { roomCode: "12345" },
    ]);
  } finally {
    capture.mockRestore();
  }
});

test("un départ va au bout même si un abonné échoue", async () => {
  const capture = spyOn(errorReporter, "capture").mockImplementation(() => {});
  const rooms = testRoomManager();
  const { room, playerId } = rooms.create("Alice");
  const bob = rooms.join(room.code, "Bob");
  if (!bob.ok) throw new Error(bob.code);
  rooms.setLobbyReady(room.code, bob.playerId, true);
  await rooms.start(room.code, playerId);
  rooms.onPlayersChange(fail);

  try {
    rooms.leave(room.code, bob.playerId);
    expect(room.game.playerIds).toEqual([playerId]);
  } finally {
    capture.mockRestore();
  }
});
