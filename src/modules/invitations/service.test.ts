import { describe, expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import { account, alice, bob, invitationSetup } from "./service-fixtures";

describe("invite", () => {
  test("envoie une invitation à un ami en ligne", async () => {
    const { service, received, code } = invitationSetup();
    const result = await service.invite(alice, code, bob.id);
    const invitation = {
      id: "invitation-1",
      roomCode: code,
      from: { userId: alice.id, pseudo: "Alice", avatarUrl: null },
      toUserId: bob.id,
      expiresAt: 61_000,
    };
    expect(result).toEqual({ ok: true, invitation });
    expect(received).toEqual([invitation]);
    expect(service.pendingFor(bob.id)).toEqual([invitation]);
  });

  test("remplace une invitation déjà envoyée pour la même salle", async () => {
    const { service, expired, code } = invitationSetup();
    await service.invite(alice, code, bob.id);
    await service.invite(alice, code, bob.id);
    expect(expired.map((i) => i.id)).toEqual(["invitation-1"]);
    expect(service.pendingFor(bob.id).map((i) => i.id)).toEqual(["invitation-2"]);
  });

  test.each([
    ["une salle inconnue", "ROOM_NOT_FOUND", { code: "99999" }],
    [
      "un compte absent de la salle",
      "NOT_IN_ROOM",
      { inviter: account(crypto.randomUUID(), "Eve") },
    ],
    ["un joueur qui n'est pas un ami", "FRIEND_NOT_FOUND", { friendId: crypto.randomUUID() }],
  ])(
    "refuse %s",
    async (_, code, override: { code?: string; inviter?: typeof alice; friendId?: string }) => {
      const setup = invitationSetup();
      const result = await setup.service.invite(
        override.inviter ?? alice,
        override.code ?? setup.code,
        override.friendId ?? bob.id,
      );
      expect(result).toMatchObject({ ok: false, code });
      expect(setup.received).toEqual([]);
    },
  );

  test("refuse un ami hors ligne", async () => {
    const { service, online, code } = invitationSetup();
    online.delete(bob.id);
    expect(await service.invite(alice, code, bob.id)).toEqual({
      ok: false,
      code: "FRIEND_OFFLINE",
    });
  });

  test("refuse un ami déjà dans la salle", async () => {
    const { service, rooms, code } = invitationSetup();
    rooms.join(code, "Bob", undefined, { userId: bob.id, avatarUrl: null });
    expect(await service.invite(alice, code, bob.id)).toEqual({
      ok: false,
      code: "ALREADY_IN_ROOM",
    });
  });

  test("refuse une salle pleine", async () => {
    const setup = invitationSetup();
    const full = setup.rooms.create("Alice", undefined, {
      capacity: 1,
      account: { userId: alice.id, avatarUrl: null },
    });
    expect(await setup.service.invite(alice, full.room.code, bob.id)).toEqual({
      ok: false,
      code: "ROOM_FULL",
    });
  });
});

describe("expiration", () => {
  test("au bout du délai", async () => {
    const { service, expired, code } = invitationSetup({ ttlMs: 10 });
    await service.invite(alice, code, bob.id);
    await waitFor(() => expired.length === 1);
    expect(service.pendingFor(bob.id)).toEqual([]);
  });

  test("quand l'ami rejoint la salle", async () => {
    const { service, rooms, expired, code } = invitationSetup();
    await service.invite(alice, code, bob.id);
    rooms.join(code, "Bob", undefined, { userId: bob.id, avatarUrl: null });
    expect(expired).toHaveLength(1);
  });

  test("quand la salle ferme", async () => {
    const { service, rooms, expired, code, host } = invitationSetup();
    await service.invite(alice, code, bob.id);
    rooms.leave(code, host.playerId);
    expect(expired).toHaveLength(1);
  });

  test("quand la partie démarre", async () => {
    const { service, rooms, expired, code, host } = invitationSetup();
    await service.invite(alice, code, bob.id);
    const guest = rooms.join(code, "Carole");
    if (!guest.ok) throw new Error(guest.code);
    rooms.setLobbyReady(code, guest.playerId, true);
    expect((await rooms.start(code, host.playerId)).ok).toBe(true);
    expect(expired).toHaveLength(1);
  });
});
