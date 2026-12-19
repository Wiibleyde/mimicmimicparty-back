import { testRoomManager } from "../../game/runtime/room-manager-fixtures";
import type { Account } from "../auth/types";
import { createInvitationService } from "./service";
import type { Invitation } from "./types";

export const account = (id: string, pseudo: string): Account => ({
  id,
  email: `${pseudo.toLowerCase()}@example.com`,
  pseudo,
  avatarKey: null,
  role: "PLAYER",
  bannedAt: null,
  bannedUntil: null,
});

export const alice = account("00000000-0000-4000-8000-00000000000a", "Alice");
export const bob = account("00000000-0000-4000-8000-00000000000b", "Bob");

export function invitationSetup({ ttlMs = 60_000 } = {}) {
  const rooms = testRoomManager();
  const friendships = new Set([`${alice.id}:${bob.id}`]);
  const online = new Set([bob.id]);
  const received: Invitation[] = [];
  const expired: Invitation[] = [];
  let ids = 0;
  const service = createInvitationService({
    rooms,
    friends: {
      areFriends: async (a, b) => friendships.has(`${a}:${b}`) || friendships.has(`${b}:${a}`),
    },
    presence: { isOnline: (id) => online.has(id) },
    events: { received: (i) => received.push(i), expired: (i) => expired.push(i) },
    ttlMs,
    newId: () => `invitation-${++ids}`,
    now: () => 1_000,
  });
  const host = rooms.create("Alice", undefined, {
    account: { userId: alice.id, avatarUrl: null },
  });
  return { rooms, service, received, expired, online, friendships, code: host.room.code, host };
}
