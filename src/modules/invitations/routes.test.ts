import { describe, expect, test } from "bun:test";
import { testRoomManager } from "../../game/runtime/room-manager-fixtures";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createInvitationRoutes } from "./routes";
import { createInvitationService } from "./service";

async function setup() {
  const { service: accounts } = testAccounts();
  const registered = await accounts.register({
    email: "alice@example.com",
    password: "motdepasse",
    pseudo: "Alice",
  });
  if (!registered.ok) throw new Error(registered.code);
  const rooms = testRoomManager();
  const friendId = crypto.randomUUID();
  const invitations = createInvitationService({
    rooms,
    friends: { areFriends: async (_, other) => other === friendId },
    presence: { isOnline: () => true },
    events: { received: () => {}, expired: () => {} },
  });
  const { room } = rooms.create("Alice", undefined, {
    account: { userId: registered.account.id, avatarUrl: null },
  });
  const router = createInvitationRoutes({ invitations, accounts });
  const invite = (
    userId: string,
    headers: Record<string, string> = sessionCookie(registered.token),
  ) =>
    router.request(`/rooms/${room.code}/invitations`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
  return { invite, friendId };
}

describe("POST /rooms/{code}/invitations", () => {
  test("invite un ami et renvoie l'id et l'expiration", async () => {
    const { invite, friendId } = await setup();
    const res = await invite(friendId);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      invitationId: expect.any(String),
      expiresAt: expect.any(Number),
    });
  });

  test("répond 404 FRIEND_NOT_FOUND pour un joueur qui n'est pas un ami", async () => {
    const res = await (await setup()).invite(crypto.randomUUID());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "FRIEND_NOT_FOUND" } });
  });

  test("répond 401 sans session", async () => {
    const { invite, friendId } = await setup();
    expect((await invite(friendId, {})).status).toBe(401);
  });
});
