import { type FriendRepository, orderedPair } from "./repository";
import type { FriendshipStatus } from "./types";

type Row = { userAId: string; userBId: string; requesterId: string; status: FriendshipStatus };

export function createMemoryFriendRepository(): FriendRepository {
  const friendships = new Map<string, Row>();
  const blocks = new Set<string>();
  const pairKey = (userId: string, otherId: string) => {
    const { userAId, userBId } = orderedPair(userId, otherId);
    return `${userAId}:${userBId}`;
  };
  const view = (userId: string, row: Row) => ({
    otherId: row.userAId === userId ? row.userBId : row.userAId,
    requesterId: row.requesterId,
    status: row.status,
  });

  return {
    async find(userId, otherId) {
      const row = friendships.get(pairKey(userId, otherId));
      return row ? view(userId, row) : null;
    },
    async listFor(userId) {
      return [...friendships.values()]
        .filter((row) => row.userAId === userId || row.userBId === userId)
        .map((row) => view(userId, row));
    },
    async request(requesterId, otherId) {
      const key = pairKey(requesterId, otherId);
      if (friendships.has(key)) return false;
      const row = { ...orderedPair(requesterId, otherId), requesterId, status: "PENDING" as const };
      friendships.set(key, row);
      return true;
    },
    async acceptRequest(requesterId, otherId) {
      const row = friendships.get(pairKey(requesterId, otherId));
      if (row?.status !== "PENDING" || row.requesterId !== requesterId) return false;
      row.status = "ACCEPTED";
      return true;
    },
    async remove(userId, otherId) {
      friendships.delete(pairKey(userId, otherId));
    },
    async block(blockerId, blockedId) {
      friendships.delete(pairKey(blockerId, blockedId));
      blocks.add(`${blockerId}>${blockedId}`);
    },
    async unblock(blockerId, blockedId) {
      blocks.delete(`${blockerId}>${blockedId}`);
    },
    async isBlocked(blockerId, blockedId) {
      return blocks.has(`${blockerId}>${blockedId}`);
    },
    async blockedBy(blockerId) {
      return [...blocks]
        .filter((key) => key.startsWith(`${blockerId}>`))
        .map((key) => key.slice(blockerId.length + 1));
    },
    async blockedEitherWay(userId) {
      return [...blocks]
        .map((key) => key.split(">"))
        .filter((pair) => pair.includes(userId))
        .flatMap((pair) => pair.filter((id) => id !== userId));
    },
  };
}
