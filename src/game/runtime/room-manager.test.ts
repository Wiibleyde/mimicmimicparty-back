import { describe, expect, mock, spyOn, test } from "bun:test";
import { featuresSchema } from "../../lib/features-schema";
import { limits } from "../../lib/limits";
import { classicMode } from "../modes/classic";
import { MIN_ONSET_GAP_MS, type SoundFeatures } from "../scoring/features";
import { NOT_SUBMITTED, scoreTake } from "../scoring/take";
import { createRoomManager, type SoundCatalog } from "./room-manager";

const reference: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 10,
  durationMs: 1_000,
  pitch: Array.from({ length: 100 }, (_, i) => 60 + Math.floor(i / 20)),
  onsets: [0, 200, 400, 600, 800],
};
const take: SoundFeatures = { ...reference, onsets: [0, 300] };

const catalog: SoundCatalog = {
  activeSoundIds: async () => ["sound-a", "sound-b", "sound-c"],
  referenceFeatures: async (ids) => new Map(ids.map((id) => [id, reference])),
};

type TestOptions = Parameters<typeof createRoomManager>[1] & { soundCatalog?: SoundCatalog };

function testRoomManager({ soundCatalog = catalog, ...options }: TestOptions = {}) {
  return createRoomManager(soundCatalog, { random: () => 0, ...options });
}

function worstCase(durationMs: number, hopMs: number, shift: number): SoundFeatures {
  return {
    version: 1,
    sampleRate: 16_000,
    hopMs,
    durationMs,
    pitch: Array.from({ length: durationMs / hopMs + 1 }, (_, i) => 50 + ((i * 7 + shift) % 40)),
    onsets: Array.from({ length: durationMs / MIN_ONSET_GAP_MS }, (_, i) => i * 50 + shift),
  };
}

describe("coût du score à la soumission", () => {
  test("score le pire cas (référence de 15 s, prise maximale) en moins de 500 ms à chaud", () => {
    const reference = worstCase(limits.soundMaxDurationMs, 10, 0);
    const take = worstCase(limits.takeMaxDurationMs, 20, 7);
    expect(featuresSchema.safeParse(take).success).toBe(true);
    scoreTake(reference, take);
    const start = performance.now();
    scoreTake(reference, take);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("roomManager.create", () => {
  test("génère un code à 5 chiffres et fait du créateur l'hôte", () => {
    const { room, playerId, token } = testRoomManager().create("Alice");
    expect(room.code).toMatch(/^\d{5}$/);
    expect(room).toMatchObject({
      hostId: playerId,
      capacity: 8,
      players: [{ id: playerId, nickname: "Alice", color: "chart-1" }],
    });
    expect(token).toBeString();
  });

  test("régénère le code s'il est déjà pris", () => {
    const codes = ["11111", "11111", "22222"];
    const rooms = testRoomManager({ generateCode: () => codes.shift() as string });
    expect(rooms.create("Alice").room.code).toBe("11111");
    expect(rooms.create("Bob").room.code).toBe("22222");
  });
});

describe("roomManager.join", () => {
  test("ajoute le joueur à la salle", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    const joined = rooms.join(room.code, "Bob");
    if (!joined.ok) throw new Error(joined.code);
    expect(joined.room.players.map((p) => p.nickname)).toEqual(["Alice", "Bob"]);
    expect(joined.playerId).not.toBe(room.hostId);
  });

  test("refuse un code inconnu", () => {
    expect(testRoomManager().join("00000", "Bob")).toEqual({
      ok: false,
      code: "ROOM_NOT_FOUND",
    });
  });

  test("refuse une salle pleine", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice", "chart-1", 1);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_FULL" });
  });

  test("refuse un pseudo déjà pris, sans tenir compte de la casse", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    expect(rooms.join(room.code, "ALICE")).toEqual({ ok: false, code: "NICKNAME_TAKEN" });
  });

  test("libère le pseudo quand le joueur quitte", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    const joined = rooms.join(room.code, "Bob");
    if (!joined.ok) throw new Error(joined.code);
    rooms.leave(room.code, joined.playerId);
    expect(rooms.join(room.code, "Bob").ok).toBe(true);
  });

  test("transfère l'hôte au plus ancien joueur restant quand l'hôte quitte", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.join(room.code, "Carol");
    rooms.leave(room.code, playerId);
    expect(room.hostId).toBe(bob.playerId);
  });

  test("supprime la salle quand elle est vide", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    rooms.leave(room.code, playerId);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });
});

describe("roomManager.connect", () => {
  test("échange le token une seule fois contre la session", () => {
    const rooms = testRoomManager();
    const { room, playerId, token } = rooms.create("Alice");
    expect(rooms.connect(token)).toEqual({ code: room.code, playerId });
    expect(rooms.connect(token)).toBeUndefined();
  });

  test("retire le joueur qui ne se connecte pas à temps", async () => {
    const rooms = testRoomManager({ connectTimeoutMs: 5 });
    const { room, token } = rooms.create("Alice");
    await Bun.sleep(20);
    expect(rooms.connect(token)).toBeUndefined();
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  test("garde le joueur connecté après le délai", async () => {
    const rooms = testRoomManager({ connectTimeoutMs: 5 });
    const { room, token } = rooms.create("Alice");
    rooms.connect(token);
    await Bun.sleep(20);
    expect(rooms.join(room.code, "Bob").ok).toBe(true);
  });
});

describe("roomManager.start", () => {
  test("lance la partie pour l'hôte, une seule fois", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: true, room });
    expect(room.game.phase).toBe("loading");
    expect(await rooms.start(room.code, playerId)).toEqual({
      ok: false,
      code: "GAME_ALREADY_STARTED",
    });
  });

  test("refuse un joueur qui n'est pas l'hôte", async () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    expect(await rooms.start(room.code, bob.playerId)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(room.game.phase).toBe("lobby");
  });

  test("laisse le nouvel hôte lancer la partie après le départ de l'ancien", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.leave(room.code, playerId);
    expect((await rooms.start(room.code, bob.playerId)).ok).toBe(true);
  });

  test("refuse le lancement tant qu'un joueur autre que l'hôte n'est pas prêt", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    const notReady = { ok: false, code: "PLAYERS_NOT_READY" } as const;
    expect(await rooms.start(room.code, playerId)).toEqual(notReady);

    rooms.setLobbyReady(room.code, bob.playerId, true);
    const carol = rooms.join(room.code, "Carol");
    if (!carol.ok) throw new Error(carol.code);
    expect(await rooms.start(room.code, playerId)).toEqual(notReady);

    rooms.leave(room.code, carol.playerId);
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: true, room });
  });

  test("ignore le statut du nouvel hôte quand l'hôte part pendant la phase prêt", async () => {
    const rooms = testRoomManager();
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    const carol = rooms.join(room.code, "Carol");
    if (!bob.ok || !carol.ok) throw new Error("join failed");
    rooms.setLobbyReady(room.code, bob.playerId, true);

    rooms.leave(room.code, aliceId);
    expect(room.hostId).toBe(bob.playerId);
    rooms.setLobbyReady(room.code, bob.playerId, false);
    expect(await rooms.start(room.code, bob.playerId)).toEqual({
      ok: false,
      code: "PLAYERS_NOT_READY",
    });

    rooms.setLobbyReady(room.code, carol.playerId, true);
    expect(await rooms.start(room.code, bob.playerId)).toEqual({ ok: true, room });
  });

  test("tire les sons de la partie dans le catalogue au lancement, sans doublon", async () => {
    const rooms = testRoomManager({ random: () => 0.5 });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(room.game.soundIds).toEqual(["sound-b", "sound-c", "sound-a"]);
    expect(room.game.round?.soundId).toBe("sound-b");
  });

  test("refuse le lancement quand le catalogue a moins de sons actifs que de rounds", async () => {
    const rooms = testRoomManager({
      soundCatalog: { ...catalog, activeSoundIds: async () => ["s1", "s2"] },
    });
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId)).toEqual({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      available: 2,
      required: 3,
    });
    expect(room.game.phase).toBe("lobby");
  });

  test("tirage libre : lance la partie avec un seul son, refuse un catalogue vide", async () => {
    const freeMode = { ...classicMode, uniqueSounds: false };
    const single = testRoomManager({
      mode: freeMode,
      soundCatalog: { ...catalog, activeSoundIds: async () => ["s1"] },
    });
    const alice = single.create("Alice");
    expect((await single.start(alice.room.code, alice.playerId)).ok).toBe(true);
    expect(alice.room.game.soundIds).toEqual(["s1", "s1", "s1"]);

    const empty = testRoomManager({
      mode: freeMode,
      soundCatalog: { ...catalog, activeSoundIds: async () => [] },
    });
    const bob = empty.create("Bob");
    expect(await empty.start(bob.room.code, bob.playerId)).toEqual({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      available: 0,
      required: 1,
    });
  });

  test("revérifie la salle après la lecture des features de référence", async () => {
    let changeRoom = () => {};
    const rooms = testRoomManager({
      soundCatalog: {
        ...catalog,
        referenceFeatures: async (ids) => {
          changeRoom();
          return catalog.referenceFeatures(ids);
        },
      },
    });
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    changeRoom = () => rooms.setLobbyReady(room.code, bob.playerId, false);
    expect(await rooms.start(room.code, playerId)).toEqual({
      ok: false,
      code: "PLAYERS_NOT_READY",
    });
    expect(room.game.phase).toBe("lobby");
    expect(room.references.size).toBe(0);
  });

  test("revérifie la salle après la lecture du catalogue", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const [first, second] = await Promise.all([
      rooms.start(room.code, playerId),
      rooms.start(room.code, playerId),
    ]);
    expect(first).toEqual({ ok: true, room });
    expect(second).toEqual({ ok: false, code: "GAME_ALREADY_STARTED" });
  });

  test("refuse de rejoindre une partie lancée", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "GAME_STARTED" });
  });
});

describe("roomManager.setLobbyReady", () => {
  test("change le statut du joueur et prévient seulement s'il change", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    const updates: boolean[] = [];
    rooms.onPlayersChange((r) => updates.push(r.players[1]?.lobbyReady ?? false));

    expect(rooms.setLobbyReady(room.code, bob.playerId, true)).toEqual({ ok: true });
    rooms.setLobbyReady(room.code, bob.playerId, true);
    rooms.setLobbyReady(room.code, bob.playerId, false);
    expect(updates).toEqual([true, false]);
  });

  test("refuse un changement de statut une fois la partie lancée", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(rooms.setLobbyReady(room.code, playerId, true)).toEqual({
      ok: false,
      code: "GAME_ALREADY_STARTED",
    });
  });
});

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
    await rooms.start(room.code, playerId);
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
  const quickMode = {
    id: "test",
    rounds: 1,
    uniqueSounds: false,
    durations: {
      listeningMs: 5,
      imitatingMs: 5,
      submitGraceMs: 0,
      revealPaddingMs: 5,
      resultsMs: 5,
    },
  };

  async function waitFor(condition: () => boolean, timeoutMs = 2_000) {
    const until = Date.now() + timeoutMs;
    while (!condition()) {
      if (Date.now() > until) throw new Error("condition not met in time");
      await Bun.sleep(2);
    }
  }

  async function playingRoom(mode = quickMode, autoReady = true) {
    const rooms = testRoomManager({ mode, loadingTimeoutMs: 5, startDelayMs: 0 });
    const phases: string[] = [];
    const { room, playerId } = rooms.create("Alice");
    rooms.onPhaseChange(({ game }) => {
      phases.push(game.phase);
      const roundId = game.round?.id ?? "";
      if (autoReady && game.phase === "loading")
        queueMicrotask(() => rooms.ready(room.code, playerId, roundId));
    });
    await rooms.start(room.code, playerId);
    return { rooms, room, phases, aliceId: playerId };
  }

  test("enchaîne toutes les phases sur les timers jusqu'à la fin de partie", async () => {
    const { phases } = await playingRoom();
    await waitFor(() => phases.includes("finished"));
    expect(phases).toEqual(["loading", "listening", "imitating", "results", "finished"]);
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
    expect(progress).toHaveLength(1);
    expect(progress[0]).not.toStartWith(`${firstId}:`);
    expect(progress[0]).toEndWith(":0");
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
    await rooms.start(room.code, playerId);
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
    await rooms.start(room.code, aliceId);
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

  async function revealingRoom(random: () => number) {
    const rooms = testRoomManager({
      mode: {
        ...quickMode,
        durations: { ...quickMode.durations, imitatingMs: 60_000, revealPaddingMs: 60_000 },
      },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
      random,
    });
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await rooms.start(room.code, aliceId);
    const roundId = room.game.round?.id ?? "";
    for (const id of [aliceId, bob.playerId]) rooms.ready(room.code, id, roundId);
    await waitFor(() => room.game.phase === "imitating");
    for (const id of [aliceId, bob.playerId]) rooms.submit(room.code, id, roundId, take);
    return { rooms, room, aliceId, bobId: bob.playerId };
  }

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

  test("charge les features de référence des sons tirés et score chaque prise", async () => {
    const referenceFeatures = mock(catalog.referenceFeatures);
    const rooms = testRoomManager({ soundCatalog: { ...catalog, referenceFeatures } });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(referenceFeatures).toHaveBeenCalledTimes(1);
    expect(referenceFeatures).toHaveBeenCalledWith(room.game.soundIds);
    expect(room.references.get("sound-a")).toEqual(reference);
    rooms.leave(room.code, playerId);
  });

  test("score chaque prise contre le son du round", async () => {
    const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0);
    const expected = scoreTake(reference, take);
    expect(room.game.round?.scores).toEqual({ [aliceId]: expected, [bobId]: expected });
    rooms.leave(room.code, aliceId);
    rooms.leave(room.code, bobId);
  });

  test("ne recalcule pas le score d'une soumission répétée", async () => {
    const rooms = testRoomManager({
      mode: { ...quickMode, durations: { ...quickMode.durations, imitatingMs: 60_000 } },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
    });
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await rooms.start(room.code, aliceId);
    const roundId = room.game.round?.id ?? "";
    for (const id of [aliceId, bob.playerId]) rooms.ready(room.code, id, roundId);
    await waitFor(() => room.game.phase === "imitating");
    const lookup = spyOn(room.references, "get");
    rooms.submit(room.code, aliceId, roundId, take);
    expect(rooms.submit(room.code, aliceId, roundId, reference)).toEqual({ ok: true });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(room.game.round?.scores).toEqual({ [aliceId]: scoreTake(reference, take) });
    rooms.leave(room.code, aliceId);
    rooms.leave(room.code, bob.playerId);
  });

  test("donne NOT_SUBMITTED à une prise dont le son n'a pas de référence", async () => {
    const rooms = testRoomManager({
      mode: { ...quickMode, durations: { ...quickMode.durations, imitatingMs: 60_000 } },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
      soundCatalog: { ...catalog, referenceFeatures: async () => new Map() },
    });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    const roundId = room.game.round?.id ?? "";
    rooms.ready(room.code, playerId, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.submit(room.code, playerId, roundId, take);
    expect(room.game.round?.scores).toEqual({ [playerId]: NOT_SUBMITTED });
    rooms.leave(room.code, playerId);
  });

  test("révèle chaque prise soumise avant les résultats", async () => {
    const { rooms, room, phases, aliceId } = await playingRoom(quickMode);
    rooms.onPhaseChange(({ game }) => {
      if (game.phase === "imitating") rooms.submit(room.code, aliceId, game.round?.id ?? "", take);
    });
    await waitFor(() => phases.includes("finished"));
    expect(phases).toEqual(["loading", "listening", "imitating", "reveal", "results", "finished"]);
  });

  test("next de l'hôte enchaîne sans double transition par l'ancien timer", async () => {
    const slow = {
      listeningMs: 5,
      imitatingMs: 5,
      submitGraceMs: 0,
      revealPaddingMs: 30,
      resultsMs: 30,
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
    expect(phases).toEqual(["loading", "listening", "imitating", "reveal", "results", "finished"]);
  });

  test("tire autant de sons que de rounds choisis", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId, 4)).toMatchObject({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      required: 4,
    });
    expect((await rooms.start(room.code, playerId, 2)).ok).toBe(true);
    expect(room.game).toMatchObject({ rounds: 2, mode: { rounds: 3 } });
    expect(room.game.soundIds).toHaveLength(2);
    rooms.leave(room.code, playerId);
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
      playerIds: [],
      soundIds: [],
      roundTotals: [],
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
    expect(room.game).toMatchObject({ phase: "loading", soundIds: ["sound-a"] });
    rooms.leave(room.code, bob.playerId);
    rooms.leave(room.code, aliceId);
  });

  test("annule le timer de phase quand la salle se vide", async () => {
    const { rooms, room, phases, aliceId } = await playingRoom(quickMode, false);
    rooms.leave(room.code, aliceId);
    await Bun.sleep(30);
    expect(phases).toEqual(["loading"]);
    expect(rooms.get(room.code)).toBeUndefined();
  });
});

describe("roomManager.reportPlayback", () => {
  async function playingRoom() {
    const rooms = testRoomManager();
    const { room, playerId: aliceId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.setLobbyReady(room.code, bob.playerId, true);
    await rooms.start(room.code, aliceId);
    const roundId = room.game.round?.id ?? "";
    return { rooms, room, roundId, aliceId, bobId: bob.playerId };
  }

  test("refuse une mesure avant le démarrage du round ou pour un autre round", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await playingRoom();
    const refused = { ok: false, code: "ROUND_NOT_FOUND" } as const;
    expect(rooms.reportPlayback(room.code, aliceId, roundId, 0)).toEqual(refused);
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    expect(rooms.reportPlayback(room.code, aliceId, "nope", 0)).toEqual(refused);
    expect(rooms.reportPlayback("00000", aliceId, roundId, 0)).toEqual(refused);
  });

  test("calcule l'écart de chaque joueur à startAt et l'écart entre joueurs", async () => {
    const { rooms, room, roundId, aliceId, bobId } = await playingRoom();
    rooms.ready(room.code, aliceId, roundId);
    rooms.ready(room.code, bobId, roundId);
    const startAt = room.game.round?.startAt ?? 0;

    const first = rooms.reportPlayback(room.code, aliceId, roundId, startAt + 12);
    expect(first).toMatchObject({ ok: true, report: { spreadMs: 0 } });

    const second = rooms.reportPlayback(room.code, bobId, roundId, startAt - 8);
    expect(second).toEqual({
      ok: true,
      room,
      report: {
        roundId,
        startAt,
        players: [
          { playerId: aliceId, deltaMs: 12 },
          { playerId: bobId, deltaMs: -8 },
        ],
        spreadMs: 20,
      },
    });
  });
});

describe("roomManager.onPlayersChange", () => {
  test("prévient à chaque arrivée et départ, sauf quand la salle est supprimée", () => {
    const rooms = testRoomManager();
    const updates: string[][] = [];
    rooms.onPlayersChange((room) => updates.push(room.players.map((p) => p.nickname)));
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.leave(room.code, playerId);
    rooms.leave(room.code, bob.playerId);
    expect(updates).toEqual([["Alice"], ["Alice", "Bob"], ["Bob"]]);
  });
});

describe("reconnexion (SCRUM-88, SCRUM-89)", () => {
  function twoPlayers(options: TestOptions = {}) {
    const rooms = testRoomManager(options);
    const host = rooms.create("Alice");
    const guest = rooms.join(host.room.code, "Bob");
    if (!guest.ok) throw new Error(guest.code);
    return { rooms, host, guest };
  }

  test("disconnect marque le joueur déconnecté sans le retirer et prévient les écouteurs", () => {
    const { rooms, host, guest } = twoPlayers();
    const events: [string, boolean][] = [];
    rooms.onConnectionChange((_room, playerId, connected) => events.push([playerId, connected]));
    rooms.disconnect(host.room.code, guest.playerId);
    expect(host.room.players.map((p) => p.connected)).toEqual([true, false]);
    expect(events).toEqual([[guest.playerId, false]]);
    rooms.disconnect(host.room.code, guest.playerId);
    expect(events).toHaveLength(1);
    rooms.leave(host.room.code, guest.playerId);
    rooms.leave(host.room.code, host.playerId);
  });

  test("le joueur est retiré à l'expiration du délai de grâce", async () => {
    const { rooms, host, guest } = twoPlayers({ reconnectGraceMs: 10 });
    rooms.disconnect(host.room.code, guest.playerId);
    await Bun.sleep(30);
    expect(host.room.players.map((p) => p.id)).toEqual([host.playerId]);
    expect(rooms.rejoin(host.room.code, guest.sessionToken)).toBeUndefined();
    rooms.leave(host.room.code, host.playerId);
  });

  test("rejoin rend la session, annule le retrait et prévient les écouteurs", async () => {
    const { rooms, host, guest } = twoPlayers({ reconnectGraceMs: 10 });
    const events: [string, boolean][] = [];
    rooms.onConnectionChange((_room, playerId, connected) => events.push([playerId, connected]));
    rooms.disconnect(host.room.code, guest.playerId);
    expect(rooms.rejoin(host.room.code, guest.sessionToken)).toEqual({
      code: host.room.code,
      playerId: guest.playerId,
    });
    await Bun.sleep(30);
    expect(host.room.players.map((p) => p.connected)).toEqual([true, true]);
    expect(events).toEqual([
      [guest.playerId, false],
      [guest.playerId, true],
    ]);
    rooms.leave(host.room.code, guest.playerId);
    rooms.leave(host.room.code, host.playerId);
  });

  test("rejoin refuse un token inconnu ou un autre code de salle", () => {
    const { rooms, host, guest } = twoPlayers();
    expect(rooms.rejoin(host.room.code, "nope")).toBeUndefined();
    expect(rooms.rejoin("00000", guest.sessionToken)).toBeUndefined();
    rooms.leave(host.room.code, guest.playerId);
    rooms.leave(host.room.code, host.playerId);
  });

  test("le token de session expire à la fermeture de la salle", () => {
    const { rooms, host, guest } = twoPlayers();
    rooms.leave(host.room.code, host.playerId);
    rooms.leave(host.room.code, guest.playerId);
    expect(rooms.rejoin(host.room.code, guest.sessionToken)).toBeUndefined();
  });

  test("rejoin avant la première connexion annule l'expulsion au timeout de connexion", async () => {
    const { rooms, host, guest } = twoPlayers({ connectTimeoutMs: 20, reconnectGraceMs: 1000 });
    rooms.connect(host.token);
    expect(rooms.rejoin(host.room.code, guest.sessionToken)).toBeDefined();
    expect(rooms.connect(guest.token)).toBeUndefined();
    await Bun.sleep(50);
    expect(host.room.players.map((p) => p.nickname)).toEqual(["Alice", "Bob"]);
    rooms.leave(host.room.code, guest.playerId);
    rooms.leave(host.room.code, host.playerId);
  });
});
