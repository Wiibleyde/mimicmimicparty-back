import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { app } from "../http/app";
import { env } from "../lib/env";
import { accountService } from "../modules/auth/service";
import { friendEvents } from "../modules/friends/events";
import { presence } from "../modules/friends/presence";
import { friendService } from "../modules/friends/service";
import { invitationService } from "../modules/invitations/service";
import { alice, bob } from "../modules/invitations/service-fixtures";
import { roomManager } from "../modules/rooms/manager";
import { sessionCookie } from "../testing/account-fixtures";
import { waitFor } from "../testing/wait-for";
import { websocketHandler } from "./handler";
import type { AccountServerMessage } from "./protocol";

const accounts = new Map([
  ["alice-token", alice],
  ["bob-token", bob],
]);
const friendsOf = new Map([
  [alice.id, [bob.id]],
  [bob.id, [alice.id]],
]);

let server: ReturnType<typeof Bun.serve>;
const spies = [
  spyOn(accountService, "authenticate").mockImplementation(async (token) => {
    const account = accounts.get(token);
    return account ? { account, renewed: false } : null;
  }),
  spyOn(friendService, "friendIds").mockImplementation(async (id) => friendsOf.get(id) ?? []),
  spyOn(friendService, "areFriends").mockImplementation(
    async (id, other) => friendsOf.get(id)?.includes(other) ?? false,
  ),
];

beforeAll(() => {
  server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
});
afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  server.stop(true);
});

async function connect(token: string) {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws/account`, {
    headers: { ...sessionCookie(token), Origin: env.frontOrigin },
  });
  const messages: AccountServerMessage[] = [];
  ws.onmessage = (event) => messages.push(JSON.parse(event.data) as AccountServerMessage);
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  const next = async (type: AccountServerMessage["type"]) => {
    await waitFor(() => messages.some((message) => message.type === type));
    const index = messages.findIndex((message) => message.type === type);
    return messages.splice(index, 1)[0];
  };
  const close = async (userId: string) => {
    ws.close();
    await waitFor(() => !presence.isOnline(userId));
  };
  return { ws, next, close };
}

const url = (path: string) => `http://localhost:${server.port}${path}`;

describe("/ws/account", () => {
  test("répond 401 sans session et 426 sans upgrade", async () => {
    expect((await fetch(url("/ws/account"))).status).toBe(401);
    expect(
      (await fetch(url("/ws/account"), { headers: sessionCookie("alice-token") })).status,
    ).toBe(426);
  });

  test("refuse une autre origine en 403", async () => {
    const headers = { ...sessionCookie("alice-token"), Origin: "https://evil.example" };
    expect((await fetch(url("/ws/account"), { headers })).status).toBe(403);
    expect((await fetch(url("/ws?token=x"), { headers })).status).toBe(403);
  });

  test("envoie la présence des amis à la connexion puis à chaque changement", async () => {
    const aliceWs = await connect("alice-token");
    expect(await aliceWs.next("presence_snapshot")).toEqual({
      type: "presence_snapshot",
      payload: { onlineIds: [] },
    });
    const bobWs = await connect("bob-token");
    expect(await bobWs.next("presence_snapshot")).toEqual({
      type: "presence_snapshot",
      payload: { onlineIds: [alice.id] },
    });
    expect(await aliceWs.next("friend_presence")).toEqual({
      type: "friend_presence",
      payload: { userId: bob.id, online: true },
    });
    await bobWs.close(bob.id);
    expect(await aliceWs.next("friend_presence")).toEqual({
      type: "friend_presence",
      payload: { userId: bob.id, online: false },
    });
    await aliceWs.close(alice.id);
  });

  test("reste en ligne tant qu'une connexion du compte est ouverte", async () => {
    const first = await connect("bob-token");
    const second = await connect("bob-token");
    first.ws.close();
    await Bun.sleep(20);
    expect(presence.isOnline(bob.id)).toBe(true);
    await second.close(bob.id);
  });

  test("transmet les invitations et leur expiration", async () => {
    const bobWs = await connect("bob-token");
    const { room, playerId } = roomManager.create("Alice", undefined, {
      account: { userId: alice.id, avatarUrl: null },
    });
    const result = await invitationService.invite(alice, room.code, bob.id);
    if (!result.ok) throw new Error(result.code);
    expect(await bobWs.next("invitation_received")).toEqual({
      type: "invitation_received",
      payload: {
        invitationId: result.invitation.id,
        roomCode: room.code,
        from: { userId: alice.id, pseudo: "Alice", avatarUrl: null },
        expiresAt: result.invitation.expiresAt,
      },
    });
    roomManager.leave(room.code, playerId);
    expect(await bobWs.next("invitation_expired")).toEqual({
      type: "invitation_expired",
      payload: { invitationId: result.invitation.id },
    });
    await bobWs.close(bob.id);
  });

  test("renvoie les invitations en attente à la connexion", async () => {
    const first = await connect("bob-token");
    const { room, playerId } = roomManager.create("Alice", undefined, {
      account: { userId: alice.id, avatarUrl: null },
    });
    await invitationService.invite(alice, room.code, bob.id);
    const second = await connect("bob-token");
    expect((await second.next("invitation_received"))?.type).toBe("invitation_received");
    roomManager.leave(room.code, playerId);
    first.ws.close();
    await second.close(bob.id);
  });

  test("signale un changement de la liste d'amis", async () => {
    const bobWs = await connect("bob-token");
    friendEvents.friendsChanged([bob.id]);
    expect(await bobWs.next("friends_changed")).toEqual({ type: "friends_changed" });
    await bobWs.close(bob.id);
  });
});
