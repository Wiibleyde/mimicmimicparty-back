import { describe, expect, test } from "bun:test";
import { type TestOptions, testRoomManager } from "./room-manager-fixtures";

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
