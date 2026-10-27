import { describe, expect, test } from "bun:test";
import { createRoomManager } from "./room-manager";

describe("roomManager.create", () => {
  test("génère un code à 5 chiffres et fait du créateur l'hôte", () => {
    const { room, playerId, token } = createRoomManager().create("Alice");
    expect(room.code).toMatch(/^\d{5}$/);
    expect(room).toMatchObject({
      hostId: playerId,
      capacity: 8,
      players: [{ id: playerId, nickname: "Alice" }],
    });
    expect(token).toBeString();
  });

  test("régénère le code s'il est déjà pris", () => {
    const codes = ["11111", "11111", "22222"];
    const rooms = createRoomManager({ generateCode: () => codes.shift() as string });
    expect(rooms.create("Alice").room.code).toBe("11111");
    expect(rooms.create("Bob").room.code).toBe("22222");
  });
});

describe("roomManager.join", () => {
  test("ajoute le joueur à la salle", () => {
    const rooms = createRoomManager();
    const { room } = rooms.create("Alice");
    const joined = rooms.join(room.code, "Bob");
    if (!joined.ok) throw new Error(joined.code);
    expect(joined.room.players.map((p) => p.nickname)).toEqual(["Alice", "Bob"]);
    expect(joined.playerId).not.toBe(room.hostId);
  });

  test("refuse un code inconnu", () => {
    expect(createRoomManager().join("00000", "Bob")).toEqual({
      ok: false,
      code: "ROOM_NOT_FOUND",
    });
  });

  test("refuse une salle pleine", () => {
    const rooms = createRoomManager();
    const { room } = rooms.create("Alice", 1);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_FULL" });
  });

  test("refuse un pseudo déjà pris, sans tenir compte de la casse", () => {
    const rooms = createRoomManager();
    const { room } = rooms.create("Alice");
    expect(rooms.join(room.code, "ALICE")).toEqual({ ok: false, code: "NICKNAME_TAKEN" });
  });

  test("libère le pseudo quand le joueur quitte", () => {
    const rooms = createRoomManager();
    const { room } = rooms.create("Alice");
    const joined = rooms.join(room.code, "Bob");
    if (!joined.ok) throw new Error(joined.code);
    rooms.leave(room.code, joined.playerId);
    expect(rooms.join(room.code, "Bob").ok).toBe(true);
  });

  test("transfère l'hôte au plus ancien joueur restant quand l'hôte quitte", () => {
    const rooms = createRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.join(room.code, "Carol");
    rooms.leave(room.code, playerId);
    expect(room.hostId).toBe(bob.playerId);
  });

  test("supprime la salle quand elle est vide", () => {
    const rooms = createRoomManager();
    const { room, playerId } = rooms.create("Alice");
    rooms.leave(room.code, playerId);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });
});

describe("roomManager.connect", () => {
  test("échange le token une seule fois contre la session", () => {
    const rooms = createRoomManager();
    const { room, playerId, token } = rooms.create("Alice");
    expect(rooms.connect(token)).toEqual({ code: room.code, playerId });
    expect(rooms.connect(token)).toBeUndefined();
  });

  test("retire le joueur qui ne se connecte pas à temps", async () => {
    const rooms = createRoomManager({ connectTimeoutMs: 5 });
    const { room, token } = rooms.create("Alice");
    await Bun.sleep(20);
    expect(rooms.connect(token)).toBeUndefined();
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  test("garde le joueur connecté après le délai", async () => {
    const rooms = createRoomManager({ connectTimeoutMs: 5 });
    const { room, token } = rooms.create("Alice");
    rooms.connect(token);
    await Bun.sleep(20);
    expect(rooms.join(room.code, "Bob").ok).toBe(true);
  });
});

describe("roomManager.start", () => {
  test("lance la partie pour l'hôte, une seule fois", () => {
    const rooms = createRoomManager();
    const { room, playerId } = rooms.create("Alice");
    expect(rooms.start(room.code, playerId)).toEqual({ ok: true, room });
    expect(room.started).toBe(true);
    expect(rooms.start(room.code, playerId)).toEqual({ ok: false, code: "GAME_ALREADY_STARTED" });
  });

  test("refuse un joueur qui n'est pas l'hôte", () => {
    const rooms = createRoomManager();
    const { room } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    expect(rooms.start(room.code, bob.playerId)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(room.started).toBe(false);
  });

  test("laisse le nouvel hôte lancer la partie après le départ de l'ancien", () => {
    const rooms = createRoomManager();
    const { room, playerId } = rooms.create("Alice");
    const bob = rooms.join(room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    rooms.leave(room.code, playerId);
    expect(rooms.start(room.code, bob.playerId).ok).toBe(true);
  });

  test("refuse de rejoindre une partie lancée", () => {
    const rooms = createRoomManager();
    const { room, playerId } = rooms.create("Alice");
    rooms.start(room.code, playerId);
    expect(rooms.join(room.code, "Bob")).toEqual({ ok: false, code: "GAME_STARTED" });
  });
});

describe("roomManager.onPlayersChange", () => {
  test("prévient à chaque arrivée et départ, sauf quand la salle est supprimée", () => {
    const rooms = createRoomManager();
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
