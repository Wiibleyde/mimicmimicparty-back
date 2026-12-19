import { describe, expect, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { openClientInRoom, useWsServer } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

const quick = { wheelMs: 0, listeningMs: 5, imitatingMs: 30, submitGraceMs: 0, countdownMs: 0 };

describe("serveur WebSocket : partie sans la roue", () => {
  useWsServer();

  test("game_started part une seule fois avec le premier loading, pas au deuxième maillon du téléphone sans fil", async () => {
    const host = roomManager.create("Rita");
    const rita = await openClientInRoom(host.token);
    const guests = await Promise.all(
      ["Sam", "Tina"].map(async (name) => {
        const guest = roomManager.join(host.room.code, name);
        if (!guest.ok) throw new Error(guest.code);
        roomManager.setLobbyReady(host.room.code, guest.playerId, true);
        return { id: guest.playerId, client: await openClientInRoom(guest.token) };
      }),
    );
    roomManager.updateSettings(host.room.code, host.playerId, { mode: "telephone" });
    const { game } = host.room;
    host.room.game = {
      ...game,
      mode: { ...game.mode, durations: { ...game.mode.durations, ...quick } },
    };

    rita.ws.send(JSON.stringify({ type: "start_game" }));
    const seen: ServerMessage[] = [];
    let roundId = "";
    for (let guard = 0; guard < 40; guard++) {
      const message = await rita.next();
      seen.push(message);
      if (message.type === "ready_progress") {
        roundId = message.payload.roundId;
        break;
      }
    }
    expect(seen.map((m) => m.type).filter((t) => t === "game_started")).toHaveLength(1);
    const types = seen.map((m) => m.type);
    expect(types.indexOf("game_started")).toBeLessThan(types.indexOf("phase_changed"));
    expect(seen.find((m) => m.type === "phase_changed")).toMatchObject({
      payload: { phase: "loading", round: { rule: null } },
    });

    for (const id of [host.playerId, ...guests.map((g) => g.id)]) {
      roomManager.ready(host.room.code, id, roundId);
    }
    seen.length = 0;
    for (let guard = 0; guard < 80; guard++) {
      const message = await rita.next();
      seen.push(message);
      if (
        message.type === "phase_changed" &&
        message.payload.phase === "loading" &&
        host.room.game.round?.chain?.activeIndex === 1
      ) {
        break;
      }
    }
    expect(host.room.game.round?.chain?.activeIndex).toBe(1);
    expect(seen.some((m) => m.type === "game_started")).toBe(false);

    rita.ws.close();
    for (const { client } of guests) client.ws.close();
    for (const player of [...host.room.players]) roomManager.leave(host.room.code, player.id);
  });

  test("avec la roue, game_started part une seule fois, avec la roue", async () => {
    const host = roomManager.create("Uri");
    roomManager.updateSettings(host.room.code, host.playerId, { wheel: true });
    const uri = await openClientInRoom(host.token);
    uri.ws.send(JSON.stringify({ type: "start_game" }));
    const seen: ServerMessage[] = [];
    for (let i = 0; i < 2; i++) seen.push(await uri.next());
    expect(seen.map((m) => m.type)).toEqual(["game_started", "phase_changed"]);
    expect(seen[1]).toMatchObject({
      payload: { phase: "wheel", round: { rule: expect.any(String) } },
    });
    uri.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });

  test("refuse un réglage de roue qui n'est pas un booléen", async () => {
    const host = roomManager.create("Vera");
    const vera = await openClientInRoom(host.token);
    vera.ws.send(JSON.stringify({ type: "update_settings", payload: { wheel: "oui" } }));
    expect(await vera.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_MESSAGE" },
    });
    expect(host.room.settings.wheel).toBe(false);
    vera.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });
});

describe("serveur WebSocket : leave", () => {
  useWsServer();

  test("retire le joueur tout de suite, ferme sa socket en 1000 et passe le rôle d'hôte", async () => {
    const host = roomManager.create("Walt");
    const walt = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Xena");
    if (!guest.ok) throw new Error(guest.code);
    await walt.next();
    const xena = await openClientInRoom(guest.token);
    const closed = new Promise<number>((resolve) =>
      walt.ws.addEventListener("close", (event) => resolve(event.code), { once: true }),
    );

    walt.ws.send(JSON.stringify({ type: "leave" }));
    expect(await closed).toBe(1000);
    expect(host.room.players.map((p) => p.id)).toEqual([guest.playerId]);
    expect(host.room.hostId).toBe(guest.playerId);
    expect(await xena.next()).toMatchObject({
      type: "players_updated",
      payload: { hostId: guest.playerId, players: [{ id: guest.playerId }] },
    });
    xena.ws.close();
    roomManager.leave(host.room.code, guest.playerId);
  });
});
