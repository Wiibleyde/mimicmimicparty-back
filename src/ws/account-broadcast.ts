import type { WSContext } from "hono/ws";
import { friendEvents } from "../modules/friends/events";
import { presence } from "../modules/friends/presence";
import { friendService } from "../modules/friends/service";
import { invitationEvents } from "../modules/invitations/events";
import { invitationService } from "../modules/invitations/service";
import type { Invitation } from "../modules/invitations/types";
import { sendAccount, sendToAccount } from "./account-sockets";
import type { AccountServerMessage } from "./protocol";

const invitationReceived = ({
  id,
  roomCode,
  from,
  expiresAt,
}: Invitation): AccountServerMessage => ({
  type: "invitation_received",
  payload: { invitationId: id, roomCode, from, expiresAt },
});

async function announce(userId: string, online: boolean) {
  const friendIds = await friendService.friendIds(userId);
  if (presence.isOnline(userId) !== online) return;
  for (const friendId of friendIds) {
    sendToAccount(friendId, { type: "friend_presence", payload: { userId, online } });
  }
}

export async function accountConnected(userId: string, ws: WSContext) {
  const cameOnline = presence.connect(userId);
  const friendIds = await friendService.friendIds(userId);
  const onlineIds = friendIds.filter((id) => presence.isOnline(id));
  sendAccount(ws, { type: "presence_snapshot", payload: { onlineIds } });
  for (const invitation of invitationService.pendingFor(userId)) {
    sendAccount(ws, invitationReceived(invitation));
  }
  if (cameOnline) await announce(userId, true);
}

export async function accountDisconnected(userId: string) {
  if (presence.disconnect(userId)) await announce(userId, false);
}

export function forwardAccountEvents() {
  friendEvents.onFriendsChanged((userIds) => {
    for (const userId of userIds) sendToAccount(userId, { type: "friends_changed" });
  });
  invitationEvents.onReceived((invitation) =>
    sendToAccount(invitation.toUserId, invitationReceived(invitation)),
  );
  invitationEvents.onExpired(({ id, toUserId }) =>
    sendToAccount(toUserId, { type: "invitation_expired", payload: { invitationId: id } }),
  );
}
