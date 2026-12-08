import type { Invitation } from "./types";

type InvitationListener = (invitation: Invitation) => void;

export type InvitationEvents = ReturnType<typeof createInvitationEvents>;

export function createInvitationEvents() {
  const received = new Set<InvitationListener>();
  const expired = new Set<InvitationListener>();
  return {
    onReceived(listener: InvitationListener) {
      received.add(listener);
    },
    onExpired(listener: InvitationListener) {
      expired.add(listener);
    },
    received(invitation: Invitation) {
      for (const listener of received) listener(invitation);
    },
    expired(invitation: Invitation) {
      for (const listener of expired) listener(invitation);
    },
  };
}

export const invitationEvents = createInvitationEvents();
