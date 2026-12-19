import { prisma } from "../../infra/prisma";
import { avatarUrl } from "../auth/account-view";
import type { AccountRepository } from "../auth/repository";
import { accountRepository } from "../auth/service";
import type { Account } from "../auth/types";
import { type FriendEvents, friendEvents } from "./events";
import { type Presence, presence } from "./presence";
import { createPrismaFriendRepository, type FriendRepository } from "./repository";
import type { FriendList, FriendResult, FriendView, RequestError } from "./types";

const toView = ({ id, pseudo, avatarKey }: Account): FriendView => ({
  userId: id,
  pseudo,
  avatarUrl: avatarUrl(avatarKey),
});

export type FriendService = ReturnType<typeof createFriendService>;

export function createFriendService({
  repository,
  accounts,
  presence,
  events,
}: {
  repository: FriendRepository;
  accounts: Pick<AccountRepository, "findByPseudo" | "findById" | "findByIds">;
  presence: Pick<Presence, "isOnline">;
  events: Pick<FriendEvents, "friendsChanged">;
}) {
  async function views(ids: string[]): Promise<FriendView[]> {
    const found = new Map((await accounts.findByIds(ids)).map((account) => [account.id, account]));
    return ids.flatMap((id) => {
      const account = found.get(id);
      return account ? [toView(account)] : [];
    });
  }

  async function areFriends(userId: string, otherId: string): Promise<boolean> {
    return (await repository.find(userId, otherId))?.status === "ACCEPTED";
  }

  async function linkWith(
    userId: string,
    targetId: string,
  ): Promise<RequestError | "RACED" | null> {
    const existing = await repository.find(userId, targetId);
    if (existing?.status === "ACCEPTED") return "ALREADY_FRIENDS";
    if (existing?.requesterId === userId) return "REQUEST_ALREADY_SENT";
    const linked = existing
      ? await repository.acceptRequest(targetId, userId)
      : await repository.request(userId, targetId);
    return linked ? null : "RACED";
  }

  return {
    async request(userId: string, pseudo: string): Promise<FriendResult<RequestError>> {
      const target = await accounts.findByPseudo(pseudo);
      if (!target || (await repository.isBlocked(target.id, userId))) {
        return { ok: false, code: "USER_NOT_FOUND" };
      }
      if (target.id === userId) return { ok: false, code: "CANNOT_FRIEND_SELF" };
      if (await repository.isBlocked(userId, target.id)) return { ok: false, code: "USER_BLOCKED" };
      let failure = await linkWith(userId, target.id);
      if (failure === "RACED") failure = await linkWith(userId, target.id);
      if (failure === "RACED") throw new Error("Friend request kept racing with another write");
      if (failure) return { ok: false, code: failure };
      events.friendsChanged([userId, target.id]);
      return { ok: true };
    },

    async accept(userId: string, requesterId: string): Promise<FriendResult<"REQUEST_NOT_FOUND">> {
      if (!(await repository.acceptRequest(requesterId, userId))) {
        return { ok: false, code: "REQUEST_NOT_FOUND" };
      }
      events.friendsChanged([userId, requesterId]);
      return { ok: true };
    },

    async decline(userId: string, otherId: string): Promise<FriendResult<"REQUEST_NOT_FOUND">> {
      if ((await repository.find(userId, otherId))?.status !== "PENDING") {
        return { ok: false, code: "REQUEST_NOT_FOUND" };
      }
      await repository.remove(userId, otherId);
      events.friendsChanged([userId, otherId]);
      return { ok: true };
    },

    async remove(userId: string, friendId: string): Promise<FriendResult<"FRIEND_NOT_FOUND">> {
      if (!(await areFriends(userId, friendId))) return { ok: false, code: "FRIEND_NOT_FOUND" };
      await repository.remove(userId, friendId);
      events.friendsChanged([userId, friendId]);
      return { ok: true };
    },

    async block(
      userId: string,
      otherId: string,
    ): Promise<FriendResult<"USER_NOT_FOUND" | "CANNOT_BLOCK_SELF">> {
      if (otherId === userId) return { ok: false, code: "CANNOT_BLOCK_SELF" };
      if (!(await accounts.findById(otherId))) return { ok: false, code: "USER_NOT_FOUND" };
      const hadFriendship = (await repository.find(userId, otherId)) !== null;
      await repository.block(userId, otherId);
      events.friendsChanged(hadFriendship ? [userId, otherId] : [userId]);
      return { ok: true };
    },

    async unblock(userId: string, otherId: string) {
      await repository.unblock(userId, otherId);
      events.friendsChanged([userId]);
    },

    areFriends,

    async friendIds(userId: string): Promise<string[]> {
      const friendships = await repository.listFor(userId);
      return friendships.filter((f) => f.status === "ACCEPTED").map((f) => f.otherId);
    },

    blockedEitherWay(userId: string): Promise<string[]> {
      return repository.blockedEitherWay(userId);
    },

    async list(userId: string): Promise<FriendList> {
      const friendships = await repository.listFor(userId);
      const ids = (keep: (f: (typeof friendships)[number]) => boolean) =>
        friendships.filter(keep).map((f) => f.otherId);
      const accepted = await views(ids((f) => f.status === "ACCEPTED"));
      return {
        friends: accepted.map((friend) => ({
          ...friend,
          online: presence.isOnline(friend.userId),
        })),
        incoming: await views(ids((f) => f.status === "PENDING" && f.requesterId !== userId)),
        outgoing: await views(ids((f) => f.status === "PENDING" && f.requesterId === userId)),
        blocked: await views(await repository.blockedBy(userId)),
      };
    },
  };
}

export const friendService = createFriendService({
  repository: createPrismaFriendRepository(prisma),
  accounts: accountRepository,
  presence,
  events: friendEvents,
});
