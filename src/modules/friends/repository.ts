import type { PrismaClient } from "../../generated/prisma/client";
import { isUniqueViolation } from "../../infra/prisma-errors";
import type { Friendship, FriendshipStatus } from "./types";

export interface FriendRepository {
  find(userId: string, otherId: string): Promise<Friendship | null>;
  listFor(userId: string): Promise<Friendship[]>;
  request(requesterId: string, otherId: string): Promise<boolean>;
  acceptRequest(requesterId: string, otherId: string): Promise<boolean>;
  remove(userId: string, otherId: string): Promise<void>;
  block(blockerId: string, blockedId: string): Promise<void>;
  unblock(blockerId: string, blockedId: string): Promise<void>;
  isBlocked(blockerId: string, blockedId: string): Promise<boolean>;
  blockedBy(blockerId: string): Promise<string[]>;
  blockedEitherWay(userId: string): Promise<string[]>;
}

export const orderedPair = (userId: string, otherId: string) =>
  userId < otherId ? { userAId: userId, userBId: otherId } : { userAId: otherId, userBId: userId };

const toFriendship = (
  userId: string,
  row: { userAId: string; userBId: string; requesterId: string; status: FriendshipStatus },
): Friendship => ({
  otherId: row.userAId === userId ? row.userBId : row.userAId,
  requesterId: row.requesterId,
  status: row.status,
});

export function createPrismaFriendRepository(prisma: PrismaClient): FriendRepository {
  return {
    async find(userId, otherId) {
      const row = await prisma.friendship.findUnique({
        where: { userAId_userBId: orderedPair(userId, otherId) },
      });
      return row && toFriendship(userId, row);
    },
    async listFor(userId) {
      const rows = await prisma.friendship.findMany({
        where: { OR: [{ userAId: userId }, { userBId: userId }] },
        orderBy: { updatedAt: "desc" },
      });
      return rows.map((row) => toFriendship(userId, row));
    },
    async request(requesterId, otherId) {
      try {
        await prisma.friendship.create({
          data: { ...orderedPair(requesterId, otherId), requesterId },
        });
        return true;
      } catch (err) {
        if (isUniqueViolation(err)) return false;
        throw err;
      }
    },
    async acceptRequest(requesterId, otherId) {
      const { count } = await prisma.friendship.updateMany({
        where: { ...orderedPair(requesterId, otherId), requesterId, status: "PENDING" },
        data: { status: "ACCEPTED" },
      });
      return count > 0;
    },
    async remove(userId, otherId) {
      await prisma.friendship.deleteMany({ where: orderedPair(userId, otherId) });
    },
    async block(blockerId, blockedId) {
      await prisma.$transaction([
        prisma.friendship.deleteMany({ where: orderedPair(blockerId, blockedId) }),
        prisma.block.upsert({
          where: { blockerId_blockedId: { blockerId, blockedId } },
          create: { blockerId, blockedId },
          update: {},
        }),
      ]);
    },
    async unblock(blockerId, blockedId) {
      await prisma.block.deleteMany({ where: { blockerId, blockedId } });
    },
    async isBlocked(blockerId, blockedId) {
      const found = await prisma.block.findUnique({
        where: { blockerId_blockedId: { blockerId, blockedId } },
      });
      return found !== null;
    },
    async blockedBy(blockerId) {
      const rows = await prisma.block.findMany({
        where: { blockerId },
        orderBy: { createdAt: "desc" },
        select: { blockedId: true },
      });
      return rows.map((row) => row.blockedId);
    },
    async blockedEitherWay(userId) {
      const rows = await prisma.block.findMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      });
      return rows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId));
    },
  };
}
