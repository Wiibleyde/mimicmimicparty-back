import { describe, expect, mock, spyOn, test } from "bun:test";
import { featuresSchema } from "../../lib/features-schema";
import { limits } from "../../lib/limits";
import { waitFor } from "../../testing/wait-for";
import { NOT_SUBMITTED, scoreTake } from "../scoring/take";
import {
  catalog,
  quickMode,
  reference,
  revealingRoom,
  startGame,
  take,
  testRoomManager,
  worstCase,
} from "./room-manager-fixtures";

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

describe("scoring des prises", () => {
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

  test("garde le retard moyen des attaques pour les titres de fin de partie", async () => {
    const late = { ...reference, onsets: reference.onsets.map((onset) => onset + 400) };
    const { rooms, room, aliceId, bobId } = await revealingRoom(() => 0, {}, late);
    expect(room.game.round?.offsetsMs).toEqual({ [aliceId]: 400, [bobId]: 400 });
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
    await startGame(rooms, room, aliceId);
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
    await startGame(rooms, room, playerId);
    const roundId = room.game.round?.id ?? "";
    rooms.ready(room.code, playerId, roundId);
    await waitFor(() => room.game.phase === "imitating");
    rooms.submit(room.code, playerId, roundId, take);
    expect(room.game.round?.scores).toEqual({ [playerId]: NOT_SUBMITTED });
    rooms.leave(room.code, playerId);
  });
});
