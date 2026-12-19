import { describe, expect, test } from "bun:test";
import { transition } from "../game/core/machine";
import type { GameEvent, GameState } from "../game/core/types";
import { scoreTake } from "../game/scoring/take";
import { roomManager } from "../modules/rooms/manager";
import {
  features,
  imitatingSteps,
  instantWheel,
  openClientInRoom,
  play,
  rejoinMessages,
  revealingGame,
  score,
  useWsServer,
} from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

describe("serveur WebSocket", () => {
  useWsServer();

  test("démarre le round quand tous les joueurs sont prêts", async () => {
    const host = roomManager.create("Judy");
    const judy = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Karl");
    if (!guest.ok) throw new Error(guest.code);
    await judy.next();
    const karl = await openClientInRoom(guest.token);
    karl.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await judy.next();
    await karl.next();

    instantWheel(host.room);
    judy.ws.send(JSON.stringify({ type: "start_game" }));
    for (const client of [judy, karl]) for (let i = 0; i < 2; i++) await client.next();
    const progress = await judy.next();
    await karl.next();
    if (progress.type !== "ready_progress") throw new Error(progress.type);
    const { roundId } = progress.payload;

    karl.ws.send(
      JSON.stringify({
        type: "imitation_submitted",
        payload: { roundId, features: { ...features, onsets: [500, 100] } },
      }),
    );
    expect(await karl.next()).toEqual({
      type: "error",
      payload: {
        code: "INVALID_MESSAGE",
        message: "`imitation_submitted` has invalid features.onsets.1: must be strictly increasing",
      },
    });

    karl.ws.send(JSON.stringify({ type: "imitation_submitted", payload: { roundId, features } }));
    expect(await karl.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_PHASE" },
    });

    karl.ws.send(JSON.stringify({ type: "ready", payload: { roundId: "nope" } }));
    expect(await karl.next()).toMatchObject({
      type: "error",
      payload: { code: "ROUND_NOT_FOUND" },
    });

    karl.ws.send(JSON.stringify({ type: "ready", payload: { roundId } }));
    const halfReady = { type: "ready_progress", payload: { roundId, ready: 1, total: 2 } } as const;
    expect(await judy.next()).toEqual(halfReady);
    expect(await karl.next()).toEqual(halfReady);

    judy.ws.send(JSON.stringify({ type: "ready", payload: { roundId } }));
    const listening = await judy.next();
    expect(listening).toMatchObject({
      type: "phase_changed",
      payload: { phase: "listening", round: { id: roundId, startAt: expect.any(Number) } },
    });
    expect(await karl.next()).toEqual(listening);
    const roundStarted = await judy.next();
    expect(roundStarted).toEqual({
      type: "round_started",
      payload: { roundId, startAt: expect.any(Number) },
    });
    expect(await karl.next()).toEqual(roundStarted);
    if (roundStarted.type !== "round_started") throw new Error(roundStarted.type);
    const { startAt } = roundStarted.payload;

    karl.ws.send(
      JSON.stringify({ type: "playback_started", payload: { roundId, playedAt: startAt + 5 } }),
    );
    const report: ServerMessage = {
      type: "playback_report",
      payload: {
        roundId,
        startAt,
        players: [{ playerId: guest.playerId, deltaMs: 5 }],
        spreadMs: 0,
      },
    };
    expect(await judy.next()).toEqual(report);
    expect(await karl.next()).toEqual(report);
    judy.ws.close();
    karl.ws.close();
  });

  test("relance une partie terminée dans la même salle quand l'hôte rejoue", async () => {
    const host = roomManager.create("Nina");
    const nina = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Oscar");
    if (!guest.ok) throw new Error(guest.code);
    await nina.next();
    const oscar = await openClientInRoom(guest.token);
    oscar.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await nina.next();
    await oscar.next();

    nina.ws.send(JSON.stringify({ type: "play_again" }));
    expect(await nina.next()).toMatchObject({ type: "error", payload: { code: "INVALID_PHASE" } });

    nina.ws.send(JSON.stringify({ type: "start_game" }));
    for (const client of [nina, oscar]) for (let i = 0; i < 3; i++) await client.next();
    const room = roomManager.get(host.room.code);
    if (!room) throw new Error("room not found");
    clearTimeout(room.phaseTimer);
    room.game = { ...room.game, phase: "finished" };

    oscar.ws.send(JSON.stringify({ type: "play_again" }));
    expect(await oscar.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    nina.ws.send(JSON.stringify({ type: "play_again" }));
    const lobby = {
      type: "phase_changed",
      payload: { phase: "lobby", round: null, deadline: null },
    };
    const players = {
      type: "players_updated",
      payload: {
        hostId: host.playerId,
        players: [
          { id: host.playerId, lobbyReady: false },
          { id: guest.playerId, lobbyReady: false },
        ],
      },
    };
    for (const client of [nina, oscar]) {
      expect(await client.next()).toEqual(lobby as ServerMessage);
      expect(await client.next()).toMatchObject(players);
    }

    oscar.ws.send(JSON.stringify({ type: "lobby_ready", payload: { ready: true } }));
    await nina.next();
    await oscar.next();
    nina.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await nina.next()).toEqual({ type: "game_started" });
    expect(await nina.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "loading", round: { index: 0, rule: null } },
    });
    nina.ws.close();
    oscar.ws.close();
  });

  test("next de l'hôte passe au reveal suivant puis au round suivant", async () => {
    const host = roomManager.create("Zoe");
    const zoe = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Abel");
    if (!guest.ok) throw new Error(guest.code);
    await zoe.next();
    const abel = await openClientInRoom(guest.token);
    const ids = [host.playerId, guest.playerId];
    const ctx = {
      now: Date.now(),
      newId: () => crypto.randomUUID(),
      loadingTimeoutMs: 60_000,
      startDelayMs: 0,
      random: () => 0,
    };
    const tick = (state: GameState): GameEvent => ({
      type: "timeout",
      phase: state.phase,
      stepId: state.round?.stepId ?? "",
    });
    const steps: (GameEvent | "tick")[] = [
      { type: "start", playerIds: ids, soundIds: ["sound-a", "sound-b"], rounds: 2 },
      "tick",
      ...ids.map((playerId): GameEvent => ({ type: "ready", playerId })),
      "tick",
      ...ids.map(
        (playerId): GameEvent => ({
          type: "submit",
          playerId,
          durationMs: 1_000,
          score: score(50),
        }),
      ),
    ];
    host.room.game = steps.reduce(
      (state, step) => transition(state, step === "tick" ? tick(state) : step, ctx).state,
      host.room.game,
    );
    expect(host.room.game.round?.revealIndex).toBe(0);

    abel.ws.send(JSON.stringify({ type: "next" }));
    expect(await abel.next()).toMatchObject({ type: "error", payload: { code: "NOT_HOST" } });

    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "reveal", round: { revealedPlayerId: host.playerId } },
    });
    const roundId = host.room.game.round?.id ?? "";
    expect(await abel.next()).toMatchObject({ type: "phase_changed" });
    const favorite = (playerId: string) =>
      JSON.stringify({ type: "favorite", payload: { roundId, playerId } });
    abel.ws.send(favorite(host.playerId));
    abel.ws.send(favorite(guest.playerId));
    expect(await abel.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_FAVORITE" },
    });
    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "results" },
    });
    expect(await zoe.next()).toMatchObject({ type: "round_results" });
    expect(await zoe.next()).toMatchObject({
      type: "leaderboard",
      payload: { entries: [{ total: 50 }, { total: 50 }] },
    });
    expect(await zoe.next()).toEqual({
      type: "favorites",
      payload: { roundId, votes: { [host.playerId]: 1 }, totals: { [host.playerId]: 1 } },
    });
    zoe.ws.send(JSON.stringify({ type: "next" }));
    expect(await zoe.next()).toMatchObject({
      type: "phase_changed",
      payload: { phase: "wheel", round: { index: 1, total: 2 } },
    });
    zoe.ws.close();
    abel.ws.close();
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("renvoie résultats du round et classement en results, classement final en finished", async () => {
    const host = roomManager.create("Yvonne");
    const guest = roomManager.join(host.room.code, "Zack");
    if (!guest.ok) throw new Error(guest.code);
    const ids = [host.playerId, guest.playerId];
    const results = play(revealingGame(host.room.game, ids, [70, 40]), ["tick", "tick"]);
    expect(results.phase).toBe("results");
    host.room.game = results;

    const roundId = results.round?.id;
    const leaderboard: ServerMessage = {
      type: "leaderboard",
      payload: {
        entries: [
          { playerId: host.playerId, total: 70, bestRound: 70, rank: 1 },
          { playerId: guest.playerId, total: 40, bestRound: 40, rank: 2 },
        ],
      },
    };
    const favorites: ServerMessage = {
      type: "favorites",
      payload: { roundId: roundId ?? "", votes: {}, totals: {} },
    };
    const atResults = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(atResults.slice(-4)).toEqual([
      expect.objectContaining({
        type: "phase_changed",
        payload: expect.objectContaining({
          round: expect.objectContaining({
            revealedScore: null,
            revealedTotal: null,
            scores: { [host.playerId]: 70, [guest.playerId]: 40 },
          }),
        }),
      }),
      {
        type: "round_results",
        payload: {
          roundId,
          scores: { [host.playerId]: score(70), [guest.playerId]: score(40) },
        },
      },
      leaderboard,
      favorites,
    ]);

    host.room.game = { ...results, phase: "finished" };
    const atFinished = await rejoinMessages(host.room.code, guest.sessionToken);
    expect(atFinished.slice(-5).map((m) => m.type)).toEqual([
      "phase_changed",
      "leaderboard",
      "favorites",
      "titles",
      "replay_takes",
    ]);
    expect(atFinished.slice(-4)).toEqual([
      leaderboard,
      favorites,
      { type: "titles", payload: { titles: [] } },
      { type: "replay_takes", payload: { takes: [] } },
    ]);
    roomManager.leave(host.room.code, guest.playerId);
    roomManager.leave(host.room.code, host.playerId);
  });

  test("score la prise soumise et fixe la deadline du reveal sur features.durationMs", async () => {
    const host = roomManager.create("Agathe");
    const agathe = await openClientInRoom(host.token);
    host.room.game = play(host.room.game, imitatingSteps([host.playerId]));
    host.room.references = new Map([["sound-a", features]]);
    const roundId = host.room.game.round?.id ?? "";
    const take = { ...features, durationMs: 1_234 };

    const before = Date.now();
    agathe.ws.send(
      JSON.stringify({ type: "imitation_submitted", payload: { roundId, features: take } }),
    );
    const reveal = await agathe.next();
    const after = Date.now();
    if (reveal.type !== "phase_changed") throw new Error(reveal.type);
    expect(reveal.payload.phase).toBe("reveal");
    expect(reveal.payload.round?.scores).toEqual({
      [host.playerId]: scoreTake(features, take).total,
    });
    expect(reveal.payload.round?.revealedScore).toEqual(scoreTake(features, take));
    const revealMs = take.durationMs + host.room.game.mode.durations.revealPaddingMs;
    expect(reveal.payload.deadline).toBeGreaterThanOrEqual(before + revealMs);
    expect(reveal.payload.deadline).toBeLessThanOrEqual(after + revealMs);
    agathe.ws.close();
    roomManager.leave(host.room.code, host.playerId);
  });
});
