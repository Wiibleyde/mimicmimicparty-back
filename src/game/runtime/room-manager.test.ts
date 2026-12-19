import { describe, expect, test } from "bun:test";
import { testRoomManager } from "./room-manager-fixtures";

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
    const { room } = rooms.create("Alice", "chart-1", { capacity: 1 });
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_FULL" });
  });

  test("refuse un pseudo déjà pris, sans tenir compte de la casse", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    expect(rooms.join(room.code, "ALICE")).toEqual({ ok: false, code: "NICKNAME_TAKEN" });
  });

  test("refuse un pseudo qui ne diffère que par un caractère invisible ou une forme Unicode", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    for (const nickname of ["Alice\u200b", "Al\u00adice", "\uff21lice"]) {
      expect(rooms.join(room.code, nickname)).toEqual({ ok: false, code: "NICKNAME_TAKEN" });
    }
  });

  test("refuse une couleur déjà prise et la libère quand le joueur quitte", () => {
    const rooms = testRoomManager();
    const { room, playerId } = rooms.create("Alice", "chart-3");
    rooms.join(room.code, "Bob");
    expect(rooms.join(room.code, "Carol", "chart-3")).toEqual({ ok: false, code: "COLOR_TAKEN" });
    rooms.leave(room.code, playerId);
    expect(rooms.join(room.code, "Carol", "chart-3").ok).toBe(true);
  });

  test("donne la première couleur libre à un joueur qui n'en choisit pas", () => {
    const rooms = testRoomManager();
    const { room } = rooms.create("Alice");
    rooms.join(room.code, "Bob", "chart-2");
    rooms.join(room.code, "Carol");
    expect(room.players.map((p) => p.color)).toEqual(["chart-1", "chart-2", "chart-3"]);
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
