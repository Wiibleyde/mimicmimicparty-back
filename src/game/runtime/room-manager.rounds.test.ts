import { describe, expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import {
  playingRoom,
  quickMode,
  revealingRoom,
  startGame,
  type TestOptions,
  take,
  testRoomManager,
} from "./room-manager-fixtures";

describe("roomManager.ready", () => {
  async function startedRoom(options?: TestOptions) {
    const rooms = testRoomManager(options);
    const updates: string[] = [];
    rooms.onReadyProgress(({ game }) =>
      updates.push(`${game.round?.readyIds.size}/${game.playerIds.length}`),
    );
    rooms.onPhaseChange(({ game }) => {
      if (game.phase === "listening") updates.push("started");
    });
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await startGame(rooms, room, playerId);
    const roundId = room.game.round?.id ?? "";
    return { rooms, room, roundId, updates, aliceId: playerId, bobId: bob.playerId };
  }

  test("crée un round en chargement au lancement de la partie", async () => {
    const { room, roundId } = await startedRoom();
    expect(roundId).toBeString();
    expect(room.game.round?.startAt).toBeUndefined();
  });

  test("démarre le round quand tous les joueurs sont prêts, une seule fois", async () => {
    const { rooms, room, roundId, updates, aliceId, bobId } = await startedRoom();
    expect(rooms.ready(room.code, bobId, roundId)).toEqual({ ok: true });
    expect(rooms.ready(room.code, bobId, roundId)).toEqual({ ok: true });
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, aliceId, roundId);
    expect(updates).toEqual(["1/2", "started"]);
  });

  test("refuse un roundId inconnu", async () => {
    const { rooms, room, bobId } = await startedRoom();
    expect(rooms.ready(room.code, bobId, "nope")).toEqual({ ok: false, code: "ROUND_NOT_FOUND" });
    expect(rooms.ready("00000", bobId, "nope")).toEqual({ ok: false, code: "ROUND_NOT_FOUND" });
  });

  test("démarre le round quand le dernier joueur pas prêt quitte", async () => {
    const { rooms, room, roundId, updates, aliceId, bobId } = await startedRoom();
    rooms.ready(room.code, aliceId, roundId);
    rooms.leave(room.code, bobId);
    expect(updates).toEqual(["1/2", "started"]);
  });

  test("retire un joueur prêt qui quitte du décompte", async () => {
    const { rooms, room, roundId, updates, aliceId } = await startedRoom();
    rooms.ready(room.code, aliceId, roundId);
    rooms.leave(room.code, aliceId);
    expect(updates).toEqual(["1/2", "0/1"]);
  });

  test("fixe l'heure de lecture à maintenant plus la marge au démarrage du round", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await startedRoom({ startDelayMs: 1_500 });
    expect(room.game.round?.startAt).toBeUndefined();
    const before = Date.now();
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    expect(room.game.round?.startAt).toBeWithin(before + 1_500, Date.now() + 1_501);
  });

  test("démarre le round au délai maximum de chargement", async () => {
    const { rooms, room, roundId, aliceId, updates } = await startedRoom({ loadingTimeoutMs: 5 });
    rooms.ready(room.code, aliceId, roundId);
    await Bun.sleep(20);
    expect(room.game.round?.startAt).toBeNumber();
    expect(updates).toEqual(["1/2", "started"]);
  });
});

describe("phases de la partie", () => {
  test("enchaîne toutes les phases sur les timers jusqu'à la fin de partie", async () => {
    const { phases } = await playingRoom();
    await waitFor(() => phases.includes("finished"));
    expect(phases).toEqual(["wheel", "loading", "listening", "imitating", "results", "finished"]);
  });

  test("charge le round suivant avec un nouvel id et un décompte de prêts à zéro", async () => {
    const { rooms, room, phases } = await playingRoom({ ...quickMode, rounds: 2 });
    const progress: string[] = [];
    rooms.onPhaseChange(({ game }) => {
      if (game.phase === "loading") progress.push(`${game.round?.id}:${game.round?.readyIds.size}`);
    });
    const firstId = room.game.round?.id;
    await waitFor(() => phases.includes("finished"));
    expect(phases.filter((phase) => phase === "loading")).toHaveLength(2);
    expect(progress).toHaveLength(2);
    expect(progress[0]).toStartWith(`${firstId}:`);
    expect(progress[1]).not.toStartWith(`${firstId}:`);
    expect(progress[1]).toEndWith(":0");
    expect(room.game.round?.index).toBe(1);
  });

  test("lance les reveals sans attendre le timer quand tous ont soumis", async () => {
    const rooms = testRoomManager({
      mode: {
        ...quickMode,
        durations: { ...quickMode.durations, imitatingMs: 60_000, revealPaddingMs: 60_000 },
      },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
    });
    const { room, playerId } = rooms.create("Alice");
    await startGame(rooms, room, playerId);
    const roundId = room.game.round?.id ?? "";
    expect(rooms.submit(room.code, playerId, roundId, take)).toEqual({
      ok: false,
      code: "INVALID_PHASE",
    });
    rooms.ready(room.code, playerId, roundId);
    await waitFor(() => room.game.phase === "imitating");
    expect(rooms.submit(room.code, playerId, "nope", take)).toEqual({
      ok: false,
      code: "ROUND_NOT_FOUND",
    });
    const before = Date.now();
    expect(rooms.submit(room.code, playerId, roundId, take)).toEqual({ ok: true });
    expect(room.game.phase).toBe("reveal");
    expect(room.game.round?.revealOrder).toEqual([playerId]);
    expect(room.game.round?.deadline).toBeGreaterThanOrEqual(before + 61_000);
    rooms.leave(room.code, playerId);
  });

  test("refuse la soumission et la mesure de synchro d'un joueur exclu", async () => {
    const rooms = testRoomManager({
      mode: {
        ...quickMode,
        durations: { ...quickMode.durations, imitatingMs: 60_000, revealPaddingMs: 60_000 },
      },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
    });
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await startGame(rooms, room, aliceId);
    const roundId = room.game.round?.id ?? "";
    rooms.ready(room.code, aliceId, roundId);
    await waitFor(() => room.game.phase === "imitating");
    const skipped = { ok: false, code: "PLAYER_SKIPPED" } as const;
    expect(rooms.reportPlayback(room.code, bob.playerId, roundId, 0)).toEqual(skipped);
    expect(rooms.submit(room.code, bob.playerId, roundId, take)).toEqual(skipped);
    expect(room.game.phase).toBe("imitating");
    rooms.leave(room.code, aliceId);
    rooms.leave(room.code, bob.playerId);
  });

  test("tire l'ordre de reveal avec le random injecté", async () => {
    for (const [random, order] of [
      [() => 0, ["bob", "alice"]],
      [() => 0.999, ["alice", "bob"]],
    ] as const) {
      const { rooms, room, aliceId, bobId } = await revealingRoom(random);
      const ids = { alice: aliceId, bob: bobId };
      expect(room.game.round?.revealOrder).toEqual(order.map((name) => ids[name]));
      rooms.leave(room.code, aliceId);
      rooms.leave(room.code, bobId);
    }
  });

  test("rediffuse la phase sans changer de deadline au départ d'un joueur pas encore révélé", async () => {
    const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
    const { deadline, stepId } = room.game.round ?? {};
    const phases: string[] = [];
    rooms.onPhaseChange(({ game }) => phases.push(game.phase));
    rooms.leave(room.code, aliceId);
    expect(phases).toEqual(["reveal"]);
    expect(room.game.round).toMatchObject({
      revealOrder: [bobId],
      revealIndex: 0,
      deadline,
      stepId,
    });
    rooms.leave(room.code, bobId);
  });

  test("révèle chaque prise soumise avant les résultats", async () => {
    const { rooms, room, phases, aliceId } = await playingRoom(quickMode);
    rooms.onPhaseChange(({ game }) => {
      if (game.phase === "imitating") rooms.submit(room.code, aliceId, game.round?.id ?? "", take);
    });
    await waitFor(() => phases.includes("finished"));
    expect(phases).toEqual([
      "wheel",
      "loading",
      "listening",
      "imitating",
      "reveal",
      "results",
      "finished",
    ]);
  });

  test("next de l'hôte enchaîne sans double transition par l'ancien timer", async () => {
    const slow = {
      wheelMs: 5,
      listeningMs: 5,
      countdownMs: 0,
      imitatingMs: 5,
      submitGraceMs: 0,
      revealPaddingMs: 30,
      takeListeningPaddingMs: 5,
      resultsMs: 30,
      funnyVoteMs: 30,
    };
    const { rooms, room, phases, aliceId } = await playingRoom({ ...quickMode, durations: slow });
    expect(rooms.next(room.code, "nope")).toEqual({ ok: false, code: "NOT_HOST" });
    expect(rooms.next(room.code, aliceId)).toEqual({ ok: false, code: "INVALID_PHASE" });
    rooms.onPhaseChange(({ game }) => {
      if (game.phase === "imitating") rooms.submit(room.code, aliceId, game.round?.id ?? "", take);
    });
    await waitFor(() => room.game.phase === "reveal");
    expect(rooms.next(room.code, aliceId)).toEqual({ ok: true });
    expect(rooms.next(room.code, aliceId)).toEqual({ ok: true });
    await Bun.sleep(60);
    expect(phases).toEqual([
      "wheel",
      "loading",
      "listening",
      "imitating",
      "reveal",
      "results",
      "finished",
    ]);
  });

  test("tire autant de sons que de rounds choisis", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId, { rounds: 4 })).toMatchObject({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      required: 4,
    });
    expect((await rooms.start(room.code, playerId, { rounds: 2 })).ok).toBe(true);
    expect(room.game).toMatchObject({ rounds: 2, mode: { rounds: 3 } });
    expect(room.game.soundIds).toHaveLength(2);
    rooms.leave(room.code, playerId);
  });

  test("garde l'enchaînement manuel choisi au lancement, auto par défaut", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect((await rooms.start(room.code, playerId, { advance: "manual" })).ok).toBe(true);
    expect(room.game.advance).toBe("manual");
  });

  test("continue la partie quand un listener lève une exception", async () => {
    const rooms = testRoomManager({ mode: quickMode, loadingTimeoutMs: 5, startDelayMs: 0 });
    rooms.onPhaseChange(() => {
      throw new Error("listener failed");
    });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    await waitFor(() => room.game.phase === "finished");
  });

  test("rejoue une partie terminée : retour au lobby, joueurs gardés, prêts remis à zéro", async () => {
    const rooms = testRoomManager({ mode: quickMode, loadingTimeoutMs: 5, startDelayMs: 0 });
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    rooms.setLobbyReady(room.code, aliceId, true);
    const refusal = { ok: false, code: "INVALID_PHASE" } as const;
    expect(rooms.playAgain(room.code, aliceId)).toEqual(refusal);
    await rooms.start(room.code, aliceId);
    expect(rooms.playAgain(room.code, aliceId)).toEqual(refusal);
    rooms.disconnect(room.code, bob.playerId);
    await waitFor(() => room.game.phase === "finished");

    const events: string[] = [];
    rooms.onPhaseChange(({ game }) => events.push(`phase:${game.phase}`));
    rooms.onPlayersChange(({ players }) => events.push(`players:${players.length}`));
    expect(rooms.playAgain(room.code, bob.playerId)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(rooms.playAgain(room.code, aliceId)).toEqual({ ok: true });

    expect(events).toEqual(["phase:lobby", "players:2"]);
    expect(room.game).toEqual({
      phase: "lobby",
      mode: quickMode,
      rounds: quickMode.rounds,
      advance: "auto",
      playerIds: [],
      soundIds: [],
      roundTotals: [],
      roundFavorites: [],
      roundTakes: [],
      funnyVotes: new Map(),
      titles: [],
    });
    expect(room.references.size).toBe(0);
    expect(room.hostId).toBe(aliceId);
    expect(room.players.map((p) => [p.nickname, p.lobbyReady, p.connected])).toEqual([
      ["Alice", false, true],
      ["Bob", false, false],
    ]);
    expect(await rooms.start(room.code, aliceId)).toEqual({ ok: false, code: "PLAYERS_NOT_READY" });
    rooms.setLobbyReady(room.code, bob.playerId, true);
    expect(await rooms.start(room.code, aliceId)).toMatchObject({ ok: true });
    expect(room.game).toMatchObject({ phase: "wheel", soundIds: ["sound-a"] });
    rooms.leave(room.code, bob.playerId);
    rooms.leave(room.code, aliceId);
  });

  test("annule le timer de phase quand la salle se vide", async () => {
    const { rooms, room, phases, aliceId } = await playingRoom(quickMode, false);
    rooms.leave(room.code, aliceId);
    await Bun.sleep(30);
    expect(phases).toEqual(["wheel"]);
    expect(rooms.get(room.code)).toBeUndefined();
  });
});
