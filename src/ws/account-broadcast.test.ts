import { expect, spyOn, test } from "bun:test";
import type { WSContext } from "hono/ws";
import { friendService } from "../modules/friends/service";
import { accountConnected, accountDisconnected } from "./account-broadcast";
import { registerAccountSocket, releaseAccountSocket } from "./account-sockets";
import type { AccountServerMessage } from "./protocol";

function fakeSocket() {
  const messages: AccountServerMessage[] = [];
  const ws = {
    raw: {},
    send: (data: string) => messages.push(JSON.parse(data) as AccountServerMessage),
  } as unknown as WSContext;
  return { ws, messages };
}

test("une connexion fermée aussitôt ouverte n'est pas annoncée en ligne après coup", async () => {
  const pending: (() => void)[] = [];
  const friendIds = spyOn(friendService, "friendIds").mockImplementation(
    (userId) =>
      new Promise((resolve) => pending.push(() => resolve(userId === "alice" ? ["bob"] : []))),
  );
  const bob = fakeSocket();
  registerAccountSocket("bob", bob.ws);

  const settled = Promise.all([
    accountConnected("alice", fakeSocket().ws),
    accountDisconnected("alice"),
  ]);
  for (let round = 0; round < 5; round++) {
    while (pending.length > 0) pending.shift()?.();
    await Bun.sleep(1);
  }
  await settled;

  expect(bob.messages).toEqual([
    { type: "friend_presence", payload: { userId: "alice", online: false } },
  ]);
  friendIds.mockRestore();
  releaseAccountSocket("bob", bob.ws);
});
