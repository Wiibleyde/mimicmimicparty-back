import { describe, expect, test } from "bun:test";
import { classicMode } from "../modes/classic";
import { catalog, testRoomManager } from "./room-manager-fixtures";

describe("roomManager.start", () => {
  test("lance la partie pour l'hôte, une seule fois", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: true, room });
    expect(room.game.phase).toBe("loading");
    expect(room.game.round?.rule).toBeNull();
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
      soundCatalog: { ...catalog, soundPool: async () => ({ ok: true, soundIds: ["s1", "s2"] }) },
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
      soundCatalog: { ...catalog, soundPool: async () => ({ ok: true, soundIds: ["s1"] }) },
    });
    const alice = single.create("Alice");
    expect((await single.start(alice.room.code, alice.playerId)).ok).toBe(true);
    expect(alice.room.game.soundIds).toEqual(["s1", "s1", "s1"]);

    const empty = testRoomManager({
      mode: freeMode,
      soundCatalog: { ...catalog, soundPool: async () => ({ ok: true, soundIds: [] }) },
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

  test("ne lit le catalogue qu'une fois pour des lancements simultanés", async () => {
    let reads = 0;
    const rooms = testRoomManager({
      soundCatalog: {
        ...catalog,
        soundPool: async (...args) => {
          reads++;
          return catalog.soundPool(...args);
        },
      },
    });
    const { room, playerId } = rooms.create("Alice");
    await Promise.all(Array.from({ length: 20 }, () => rooms.start(room.code, playerId)));
    expect(reads).toBe(1);
    expect(room.game.phase).toBe("loading");
  });

  test("permet de relancer après un lancement en erreur", async () => {
    let down = true;
    const rooms = testRoomManager({
      soundCatalog: {
        ...catalog,
        soundPool: async (...args) => {
          if (down) throw new Error("database down");
          return catalog.soundPool(...args);
        },
      },
    });
    const { room, playerId } = rooms.create("Alice");
    await expect(rooms.start(room.code, playerId)).rejects.toThrow("database down");
    down = false;
    expect((await rooms.start(room.code, playerId)).ok).toBe(true);
  });

  test("refuse de rejoindre une partie lancée", async () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "GAME_STARTED" });
  });
});
