import { describe, expect, spyOn, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { takeService } from "../modules/takes/service";
import {
  openClientInRoom,
  play,
  rejoinMessages,
  revealingGame,
  score,
  server,
  useWsServer,
} from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

describe("serveur WebSocket", () => {
  useWsServer();

  test("marque le joueur déconnecté sans le retirer de sa salle", async () => {
    const { room, token, playerId: daveId } = roomManager.create("Dave");
    const host = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
    await new Promise((resolve) => host.addEventListener("open", resolve, { once: true }));
    host.close();
    await new Promise((resolve) => host.addEventListener("close", resolve, { once: true }));
    await Bun.sleep(10);
    expect(room.players).toMatchObject([{ id: daveId, connected: false }]);
    roomManager.leave(room.code, daveId);
  });

  test("restaure l'état et prévient les autres joueurs quand un joueur se reconnecte", async () => {
    const host = roomManager.create("Trent");
    const guest = roomManager.join(host.room.code, "Uma");
    if (!guest.ok) throw new Error(guest.code);
    const trent = await openClientInRoom(host.token);
    const uma = await openClientInRoom(guest.token);
    uma.ws.close();
    expect(await trent.next()).toMatchObject({ type: "players_updated" });
    expect(await trent.next()).toEqual({
      type: "player_disconnected",
      payload: { playerId: guest.playerId },
    });

    const back = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
    const messages: ServerMessage[] = [];
    back.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data))));
    await new Promise((resolve) => back.addEventListener("open", resolve, { once: true }));
    back.send(
      JSON.stringify({
        type: "rejoin",
        payload: { code: host.room.code, sessionToken: guest.sessionToken },
      }),
    );
    expect(await trent.next()).toMatchObject({ type: "players_updated" });
    expect(await trent.next()).toEqual({
      type: "player_reconnected",
      payload: { playerId: guest.playerId },
    });
    await Bun.sleep(10);
    expect(messages[0]).toEqual({ type: "welcome", payload: { clientId: guest.playerId } });
    expect(messages.map((m) => m.type)).toContain("players_updated");
    expect(host.room.players.every((p) => p.connected)).toBe(true);
    back.close();
    trent.ws.close();
  });

  test("renvoie la phase lobby à un joueur qui revient quand la salle y est", async () => {
    const host = roomManager.create("Wanda");
    const messages = await rejoinMessages(host.room.code, host.sessionToken);
    expect(messages.at(-1)).toEqual({
      type: "phase_changed",
      payload: { phase: "lobby", round: null, deadline: null },
    });
    roomManager.leave(host.room.code, host.playerId);
  });

  test("renvoie la roue en cours, avec game_started au premier round, à un joueur qui revient", async () => {
    const host = roomManager.create("Uma");
    const guest = roomManager.join(host.room.code, "Victor");
    if (!guest.ok) throw new Error(guest.code);
    const playerIds = [host.playerId, guest.playerId];
    host.room.game = play(host.room.game, [{ type: "start", playerIds, soundIds: ["sound-a"] }]);

    const messages = await rejoinMessages(host.room.code, guest.sessionToken);
    const started = messages.findIndex((m) => m.type === "game_started");
    expect(started).toBeGreaterThan(-1);
    expect(messages[started + 1]).toMatchObject({
      type: "phase_changed",
      payload: {
        phase: "wheel",
        round: { index: 0, rule: "saturated", startAt: expect.any(Number) },
        deadline: expect.any(Number),
      },
    });
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("renvoie l'ordre de reveal et les seuls scores révélés à un joueur qui se reconnecte", async () => {
    const host = roomManager.create("Wendy");
    const guest = roomManager.join(host.room.code, "Xavier");
    if (!guest.ok) throw new Error(guest.code);
    host.room.game = revealingGame(host.room.game, [host.playerId, guest.playerId], [70, 40]);
    expect(host.room.game.phase).toBe("reveal");
    const takeUrl = `/rooms/${host.room.code}/rounds/${host.room.game.round?.id}/takes/${guest.playerId}.mp3`;
    const revealedTake = spyOn(takeService, "revealedTakeUrl").mockReturnValue(takeUrl);

    const messages = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(messages.find((m) => m.type === "phase_changed")).toMatchObject({
      payload: {
        phase: "reveal",
        round: {
          revealOrder: [guest.playerId, host.playerId],
          revealedPlayerId: guest.playerId,
          takeUrl,
          revealedScore: score(40),
          revealedTotal: 40,
          scores: { [guest.playerId]: 40 },
        },
        deadline: expect.any(Number),
      },
    });
    expect(revealedTake).toHaveBeenCalledWith(host.room);
    revealedTake.mockRestore();
    expect(messages.map((m) => m.type)).not.toContain("round_results");
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("refuse un rejoin avec une session invalide", async () => {
    const host = roomManager.create("Victor");
    const bad = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
    const received: ServerMessage[] = [];
    bad.addEventListener("message", (e) => received.push(JSON.parse(String(e.data))));
    await new Promise((resolve) => bad.addEventListener("open", resolve, { once: true }));
    bad.send(
      JSON.stringify({ type: "rejoin", payload: { code: host.room.code, sessionToken: "nope" } }),
    );
    await new Promise((resolve) => bad.addEventListener("close", resolve, { once: true }));
    expect(received).toMatchObject([{ type: "error", payload: { code: "INVALID_SESSION" } }]);
    roomManager.leave(host.room.code, host.playerId);
  });
});
