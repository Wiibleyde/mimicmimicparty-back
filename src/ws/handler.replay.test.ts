import { expect, spyOn, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { takeService } from "../modules/takes/service";
import { openClientInRoom, useWsServer } from "./handler-fixtures";

useWsServer();

const control = { roundId: "r1", playerId: "p1", positionMs: 0, playing: true };

test("diffuse l'état du replay à toute la salle, refuse avec INVALID_REPLAY", async () => {
  const host = roomManager.create("Alice");
  const alice = await openClientInRoom(host.token);
  const guest = roomManager.join(host.room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);
  await alice.next();
  const bob = await openClientInRoom(guest.token);

  alice.ws.send(JSON.stringify({ type: "replay_control", payload: control }));
  expect(await alice.next()).toMatchObject({ type: "error", payload: { code: "INVALID_REPLAY" } });

  const state = { roundId: "r1", playerId: "p1", positionMs: 0, startAt: 1_000 };
  const spy = spyOn(takeService.replays, "control");
  spy.mockReturnValue({ ok: true, room: host.room, state });
  alice.ws.send(JSON.stringify({ type: "replay_control", payload: control }));
  for (const client of [alice, bob]) {
    expect(await client.next()).toEqual({ type: "replay_state", payload: state });
  }
  spy.mockRestore();

  host.room.game = { ...host.room.game, phase: "finished" };
  bob.ws.send(JSON.stringify({ type: "keep_takes", payload: { keep: false } }));
  expect(await alice.next()).toEqual({ type: "replay_takes", payload: { takes: [] } });
  alice.ws.close();
  bob.ws.close();
  roomManager.leave(host.room.code, guest.playerId);
  roomManager.leave(host.room.code, host.playerId);
});
