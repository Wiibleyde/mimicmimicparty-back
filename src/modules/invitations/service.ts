import type { Room } from "../../game/runtime/room";
import { avatarUrl } from "../auth/account-view";
import type { Account } from "../auth/types";
import { presence } from "../friends/presence";
import { friendService } from "../friends/service";
import { roomManager } from "../rooms/manager";
import { type InvitationEvents, invitationEvents } from "./events";
import type { Invitation, InviteResult } from "./types";

const INVITATION_TTL_MS = 5 * 60_000;

type RoomSource = {
  get(code: string): Room | undefined;
  onPhaseChange(listener: (room: Room) => void): void;
  onPlayersChange(listener: (room: Room) => void): void;
  onRoomClosed(listener: (code: string) => void): void;
};

export type InvitationService = ReturnType<typeof createInvitationService>;

export function createInvitationService({
  rooms,
  friends,
  presence,
  events,
  ttlMs = INVITATION_TTL_MS,
  newId = () => crypto.randomUUID(),
  now = Date.now,
}: {
  rooms: RoomSource;
  friends: { areFriends(userId: string, otherId: string): Promise<boolean> };
  presence: { isOnline(userId: string): boolean };
  events: Pick<InvitationEvents, "received" | "expired">;
  ttlMs?: number;
  newId?: () => string;
  now?: () => number;
}) {
  const pending = new Map<string, Invitation & { timer: ReturnType<typeof setTimeout> }>();

  function expire(invitationId: string) {
    const invitation = pending.get(invitationId);
    if (!invitation) return;
    clearTimeout(invitation.timer);
    pending.delete(invitationId);
    const { timer, ...expired } = invitation;
    events.expired(expired);
  }

  const expireWhere = (keep: (invitation: Invitation) => boolean) => {
    for (const invitation of [...pending.values()]) if (keep(invitation)) expire(invitation.id);
  };

  rooms.onRoomClosed((code) => expireWhere((invitation) => invitation.roomCode === code));
  rooms.onPhaseChange((room) => {
    if (room.game.phase !== "lobby") expireWhere((invitation) => invitation.roomCode === room.code);
  });
  rooms.onPlayersChange((room) => {
    const inRoom = new Set(room.players.map((player) => player.userId));
    expireWhere(
      (invitation) => invitation.roomCode === room.code && inRoom.has(invitation.toUserId),
    );
  });

  return {
    async invite(inviter: Account, code: string, friendId: string): Promise<InviteResult> {
      const room = rooms.get(code);
      if (!room) return { ok: false, code: "ROOM_NOT_FOUND" };
      if (!room.players.some((player) => player.userId === inviter.id)) {
        return { ok: false, code: "NOT_IN_ROOM" };
      }
      if (room.game.phase !== "lobby") return { ok: false, code: "GAME_STARTED" };
      if (room.players.length >= room.capacity) return { ok: false, code: "ROOM_FULL" };
      if (room.players.some((player) => player.userId === friendId)) {
        return { ok: false, code: "ALREADY_IN_ROOM" };
      }
      if (!(await friends.areFriends(inviter.id, friendId))) {
        return { ok: false, code: "FRIEND_NOT_FOUND" };
      }
      if (!presence.isOnline(friendId)) return { ok: false, code: "FRIEND_OFFLINE" };
      const existing = [...pending.values()].find(
        (invitation) => invitation.roomCode === code && invitation.toUserId === friendId,
      );
      if (existing) expire(existing.id);
      const invitation: Invitation = {
        id: newId(),
        roomCode: code,
        from: {
          userId: inviter.id,
          pseudo: inviter.pseudo,
          avatarUrl: avatarUrl(inviter.avatarKey),
        },
        toUserId: friendId,
        expiresAt: now() + ttlMs,
      };
      const timer = setTimeout(() => expire(invitation.id), ttlMs);
      timer.unref();
      pending.set(invitation.id, { ...invitation, timer });
      events.received(invitation);
      return { ok: true, invitation };
    },

    pendingFor(userId: string): Invitation[] {
      return [...pending.values()]
        .filter((invitation) => invitation.toUserId === userId)
        .map(({ timer, ...invitation }) => invitation);
    },
  };
}

export const invitationService = createInvitationService({
  rooms: roomManager,
  friends: friendService,
  presence,
  events: invitationEvents,
});
