import { describe, expect, test } from "bun:test";
import type { Player } from "../game/runtime/room";
import { roomManager } from "../modules/rooms/manager";
import { catalog, instantWheel, openClientInRoom, useWsServer } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

describe("serveur WebSocket", () => {
  useWsServer();

  test("diffuse la liste des joueurs à chaque arrivée et départ", async () => {
    const host = roomManager.create("Frank", "chart-2");
    const frank = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Grace", "chart-3");
    if (!guest.ok) throw new Error(guest.code);
    const frankPlayer: Player = {
      id: host.playerId,
      nickname: "Frank",
      color: "chart-2",
      userId: null,
      avatarUrl: null,
      lobbyReady: false,
      connected: true,
    };
    const gracePlayer: Player = {
      id: guest.playerId,
      nickname: "Grace",
      color: "chart-3",
      userId: null,
      avatarUrl: null,
      lobbyReady: false,
      connected: true,
    };
    expect(await frank.next()).toEqual({
      type: "players_updated",
      payload: { hostId: host.playerId, players: [frankPlayer, gracePlayer] },
    });

    const grace = await openClientInRoom(guest.token);
    frank.ws.close();
    expect(await grace.next()).toEqual({
      type: "players_updated",
      payload: {
        hostId: host.playerId,
        players: [{ ...frankPlayer, connected: false }, gracePlayer],
      },
    });
    expect(await grace.next()).toEqual({
      type: "player_disconnected",
      payload: { playerId: host.playerId },
    });
    roomManager.leave(host.room.code, host.playerId);
    expect(await grace.next()).toEqual({
      type: "players_updated",
      payload: { hostId: guest.playerId, players: [gracePlayer] },
    });
    grace.ws.close();
  });

  test("lance la partie pour tous les joueurs quand l'hôte le demande", async () => {
    const host = roomManager.create("Heidi");
    const heidi = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Ivan");
    if (!guest.ok) throw new Error(guest.code);
    await heidi.next();
    const ivan = await openClientInRoom(guest.token);

    ivan.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await ivan.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toMatchObject({
      type: "error",
      payload: { code: "PLAYERS_NOT_READY" },
    });

    ivan.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    const ivanReady = await heidi.next();
    expect(ivanReady).toMatchObject({
      type: "players_updated",
      payload: { players: [{ lobbyReady: false }, { id: guest.playerId, lobbyReady: true }] },
    });
    expect(await ivan.next()).toEqual(ivanReady);

    heidi.ws.send(JSON.stringify({ type: "update_settings", payload: { wheel: true } }));
    const wheelOn = {
      type: "settings_updated",
      payload: { packIds: [], mode: "classic", wheel: true },
    };
    expect(await heidi.next()).toEqual(wheelOn as ServerMessage);
    expect(await ivan.next()).toEqual(wheelOn as ServerMessage);

    instantWheel(host.room);
    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toEqual({ type: "game_started" });
    expect(await ivan.next()).toEqual({ type: "game_started" });
    const wheel = await heidi.next();
    if (wheel.type !== "phase_changed") throw new Error(wheel.type);
    const soundId = wheel.payload.round?.soundId;
    expect(wheel).toEqual({
      type: "phase_changed",
      payload: {
        phase: "wheel",
        round: {
          id: expect.any(String),
          index: 0,
          total: 3,
          mode: "classic",
          rule: expect.any(String),
          soundId: expect.stringMatching(/^sound-[abc]$/),
          soundUrl: `/sounds/${soundId}/playback.mp3`,
          startAt: expect.any(Number),
          skippedIds: [],
          revealOrder: [],
          revealedPlayerId: null,
          takeUrl: null,
          revealedScore: null,
          revealedTotal: null,
          scores: {},
          chain: null,
          mystery: null,
          vote: null,
        },
        deadline: expect.any(Number),
      },
    });
    expect(await ivan.next()).toEqual(wheel);
    const roundId = wheel.payload.round?.id ?? "";
    const loading = await heidi.next();
    expect(loading).toMatchObject({
      type: "phase_changed",
      payload: {
        phase: "loading",
        round: { id: roundId, rule: wheel.payload.round?.rule, startAt: null },
      },
    });
    expect(await ivan.next()).toEqual(loading);
    const progress = await heidi.next();
    expect(progress).toEqual({ type: "ready_progress", payload: { roundId, ready: 0, total: 2 } });
    expect(await ivan.next()).toEqual(progress);

    heidi.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await heidi.next()).toMatchObject({
      type: "error",
      payload: { code: "GAME_ALREADY_STARTED" },
    });
    heidi.ws.close();
    ivan.ws.close();
  });

  test("refuse le lancement avec une erreur claire si le catalogue est trop petit", async () => {
    const host = roomManager.create("Rupert");
    const rupert = await openClientInRoom(host.token);
    catalog.mockResolvedValueOnce(["sound-a"]);

    rupert.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await rupert.next()).toEqual({
      type: "error",
      payload: {
        code: "NOT_ENOUGH_SOUNDS",
        message: "Pas assez de sons actifs dans le catalogue : 1 pour 3 nécessaires",
      },
    });
    rupert.ws.close();
  });

  test("lance la partie avec le nombre de rounds choisi par l'hôte", async () => {
    const host = roomManager.create("Yann");
    const yann = await openClientInRoom(host.token);
    yann.ws.send(JSON.stringify({ type: "start_game", payload: { rounds: 11 } }));
    expect(await yann.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_MESSAGE" },
    });
    expect(host.room.game.phase).toBe("lobby");

    yann.ws.send(JSON.stringify({ type: "start_game", payload: { rounds: 2 } }));
    expect(await yann.next()).toEqual({ type: "game_started" });
    expect(await yann.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "loading", round: { index: 0, total: 2, rule: null } },
    });
    expect(host.room.game.mode.rounds).toBe(3);
    expect(await yann.next()).toMatchObject({ type: "ready_progress" });

    yann.ws.send(JSON.stringify({ type: "next" }));
    expect(await yann.next()).toMatchObject({ type: "error", payload: { code: "INVALID_PHASE" } });
    yann.ws.send(JSON.stringify({ type: "reveal_player", payload: { playerId: host.playerId } }));
    expect(await yann.next()).toMatchObject({ type: "error", payload: { code: "INVALID_PHASE" } });
    yann.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });
});
