import { describe, expect, test } from "bun:test";
import type { SoundCatalog } from "./room";
import { catalog, testRoomManager } from "./room-manager-fixtures";

const packSounds: Record<string, string[]> = {
  animals: ["cat", "dog", "cow", "owl"],
  tiny: ["bell"],
};

const packCatalog: SoundCatalog = {
  ...catalog,
  soundPool: async (packIds) => {
    if (!packIds) return catalog.soundPool();
    if (packIds.includes("shop")) return { ok: false, code: "PACK_LOCKED" };
    if (packIds.some((id) => !packSounds[id])) return { ok: false, code: "PACK_UNAVAILABLE" };
    return { ok: true, soundIds: packIds.flatMap((id) => packSounds[id] ?? []) };
  },
};

describe("roomManager.start avec des packs", () => {
  test("tire tous les sons dans les packs choisis", async () => {
    const rooms = testRoomManager({ soundCatalog: packCatalog, random: () => 0.5 });
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId, { packIds: ["animals"] })).toEqual({
      ok: true,
      room,
    });
    expect(room.game.soundIds).toHaveLength(3);
    for (const id of room.game.soundIds) expect(packSounds.animals).toContain(id);
  });

  test("sans pack, tire dans tout le catalogue", async () => {
    const rooms = testRoomManager({ soundCatalog: packCatalog });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(room.game.soundIds.toSorted()).toEqual(["sound-a", "sound-b", "sound-c"]);
  });

  test("refuse un pack verrouillé ou indisponible et reste dans le lobby", async () => {
    const rooms = testRoomManager({ soundCatalog: packCatalog });
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId, { packIds: ["animals", "shop"] })).toEqual({
      ok: false,
      code: "PACK_LOCKED",
    });
    expect(await rooms.start(room.code, playerId, { packIds: ["gone"] })).toEqual({
      ok: false,
      code: "PACK_UNAVAILABLE",
    });
    expect(room.game.phase).toBe("lobby");
    expect(room.references.size).toBe(0);
  });

  test("refuse des packs qui n'ont pas assez de sons actifs pour les rounds", async () => {
    const rooms = testRoomManager({ soundCatalog: packCatalog });
    const { room, playerId } = rooms.create("Alice");
    expect(await rooms.start(room.code, playerId, { packIds: ["tiny"], rounds: 2 })).toEqual({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      available: 1,
      required: 2,
    });
    expect(room.game.phase).toBe("lobby");
  });

  test("revérifie la salle avant de refuser les packs", async () => {
    let leave = () => {};
    const rooms = testRoomManager({
      soundCatalog: {
        ...packCatalog,
        soundPool: async (packIds) => {
          leave();
          return packCatalog.soundPool(packIds);
        },
      },
    });
    const { room, playerId } = rooms.create("Alice");
    leave = () => rooms.leave(room.code, playerId);
    expect(await rooms.start(room.code, playerId, { packIds: ["shop"] })).toEqual({
      ok: false,
      code: "NOT_HOST",
    });
  });
});
