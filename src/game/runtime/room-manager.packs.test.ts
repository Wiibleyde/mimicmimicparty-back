import { describe, expect, test } from "bun:test";
import type { Room, RoomSettings, SoundCatalog } from "./room";
import { catalog, testRoomManager } from "./room-manager-fixtures";

const packSounds: Record<string, string[]> = {
  animals: ["cat", "dog", "cow", "owl"],
  tiny: ["bell"],
};

const packCatalog: SoundCatalog = {
  ...catalog,
  soundPool: async (packIds) => {
    if (!packIds) return catalog.soundPool(undefined, null);
    if (packIds.includes("shop")) return { ok: false, code: "PACK_LOCKED" };
    if (packIds.some((id) => !packSounds[id])) return { ok: false, code: "PACK_UNAVAILABLE" };
    return { ok: true, soundIds: packIds.flatMap((id) => packSounds[id] ?? []) };
  },
};

function lobbyWithPacks(packIds: string[], options: Parameters<typeof testRoomManager>[0] = {}) {
  const rooms = testRoomManager({ soundCatalog: packCatalog, ...options });
  const { room, playerId } = rooms.create("Alice");
  expect(rooms.updateSettings(room.code, playerId, { packIds })).toEqual({ ok: true });
  return { rooms, room, playerId };
}

describe("roomManager.updateSettings", () => {
  test("garde les packs choisis par l'hôte et ne notifie qu'un changement", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const notified: Room[] = [];
    rooms.onSettingsChange((changed) => notified.push(changed));

    expect(room.settings).toEqual({
      packIds: [],
      mode: "classic",
      voiceChatMode: "between_rounds",
    });
    rooms.updateSettings(room.code, playerId, { packIds: ["animals", "tiny"] });
    rooms.updateSettings(room.code, playerId, { packIds: ["animals", "tiny"] });
    rooms.updateSettings(room.code, playerId, { packIds: [] });

    expect(notified).toEqual([room, room]);
    expect(room.settings).toEqual({
      packIds: [],
      mode: "classic",
      voiceChatMode: "between_rounds",
    });
  });

  test("refuse un invité et une partie lancée", async () => {
    const { rooms, room, playerId } = lobbyWithPacks(["animals"]);
    const guest = rooms.join(room.code, "Bob");
    if (!guest.ok) throw new Error(guest.code);
    expect(rooms.updateSettings(room.code, guest.playerId, { packIds: [] })).toEqual({
      ok: false,
      code: "NOT_HOST",
    });
    rooms.setLobbyReady(room.code, guest.playerId, true);
    await rooms.start(room.code, playerId);
    expect(rooms.updateSettings(room.code, playerId, { packIds: [] })).toEqual({
      ok: false,
      code: "GAME_ALREADY_STARTED",
    });
    expect(room.settings).toEqual({
      packIds: ["animals"],
      mode: "classic",
      voiceChatMode: "between_rounds",
    });
  });
});

describe("roomManager.start avec des packs", () => {
  test("tire tous les sons dans les packs choisis", async () => {
    const { rooms, room, playerId } = lobbyWithPacks(["animals"], { random: () => 0.5 });
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: true, room });
    expect(room.game.soundIds).toHaveLength(3);
    for (const id of room.game.soundIds) expect(packSounds.animals).toContain(id);
  });

  test("sans pack, tire dans tout le catalogue", async () => {
    const rooms = testRoomManager({ soundCatalog: packCatalog });
    const { room, playerId } = rooms.create("Alice");
    await rooms.start(room.code, playerId);
    expect(room.game.soundIds.toSorted()).toEqual(["sound-a", "sound-b", "sound-c"]);
  });

  test("vérifie les packs avec le compte de l'hôte", async () => {
    const hosts: (string | null)[] = [];
    const rooms = testRoomManager({
      soundCatalog: {
        ...packCatalog,
        soundPool: async (packIds, hostUserId) => {
          hosts.push(hostUserId);
          return packCatalog.soundPool(packIds, hostUserId);
        },
      },
    });
    const account = { userId: "user-alice", avatarUrl: null };
    const signedIn = rooms.create("Alice", undefined, { account });
    const guest = rooms.create("Bob");
    await rooms.start(signedIn.room.code, signedIn.playerId);
    await rooms.start(guest.room.code, guest.playerId);
    expect(hosts).toEqual(["user-alice", null]);
  });

  test("refuse un pack verrouillé ou indisponible et reste dans le lobby", async () => {
    const { rooms, room, playerId } = lobbyWithPacks(["animals", "shop"]);
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: false, code: "PACK_LOCKED" });
    rooms.updateSettings(room.code, playerId, { packIds: ["gone"] });
    expect(await rooms.start(room.code, playerId)).toEqual({
      ok: false,
      code: "PACK_UNAVAILABLE",
    });
    expect(room.game.phase).toBe("lobby");
    expect(room.references.size).toBe(0);
  });

  test("refuse des packs qui n'ont pas assez de sons actifs pour les rounds", async () => {
    const { rooms, room, playerId } = lobbyWithPacks(["tiny"]);
    expect(await rooms.start(room.code, playerId, { rounds: 2 })).toEqual({
      ok: false,
      code: "NOT_ENOUGH_SOUNDS",
      available: 1,
      required: 2,
    });
    expect(room.game.phase).toBe("lobby");
  });

  test("revérifie la salle avant de refuser les packs", async () => {
    let leave = () => {};
    const { rooms, room, playerId } = lobbyWithPacks(["shop"], {
      soundCatalog: {
        ...packCatalog,
        soundPool: async (packIds, hostUserId) => {
          leave();
          return packCatalog.soundPool(packIds, hostUserId);
        },
      },
    });
    leave = () => rooms.leave(room.code, playerId);
    expect(await rooms.start(room.code, playerId)).toEqual({ ok: false, code: "NOT_HOST" });
  });

  test.each<["soundPool" | "referenceFeatures", Partial<RoomSettings>]>([
    ["soundPool", { mode: "telephone" }],
    ["soundPool", { packIds: ["tiny", "animals"] }],
    ["referenceFeatures", { mode: "telephone" }],
    ["referenceFeatures", { packIds: ["tiny", "animals"] }],
  ])(
    "refuse le lancement si %s voit les réglages passer à %j, puis accepte de relancer",
    async (read, changes) => {
      let change = () => {};
      const { rooms, room, playerId } = lobbyWithPacks(["animals"], {
        soundCatalog: {
          ...packCatalog,
          soundPool: async (...args) => {
            if (read === "soundPool") change();
            return packCatalog.soundPool(...args);
          },
          referenceFeatures: async (ids) => {
            if (read === "referenceFeatures") change();
            return packCatalog.referenceFeatures(ids);
          },
        },
      });
      for (const name of ["Bob", "Carol"]) {
        const guest = rooms.join(room.code, name);
        if (!guest.ok) throw new Error(guest.code);
        rooms.setLobbyReady(room.code, guest.playerId, true);
      }
      change = () => rooms.updateSettings(room.code, playerId, changes);
      expect(await rooms.start(room.code, playerId)).toEqual({
        ok: false,
        code: "PLAYERS_NOT_READY",
      });
      expect(room.game.phase).toBe("lobby");
      expect(await rooms.start(room.code, playerId)).toEqual({ ok: true, room });
    },
  );
});
