import { type ModerationEvents, moderationEvents } from "../modules/moderation/events";
import { roomManager } from "../modules/rooms/manager";
import { type SubmissionEvents, submissionEvents } from "../modules/submissions/events";
import { closeAccountSockets, sendToAccount } from "./account-sockets";
import { POLICY_VIOLATION } from "./handler";
import { closeSocket } from "./sockets";

const BANNED = "Account banned";

export function enforceSanctions(
  events: ModerationEvents = moderationEvents,
  rooms: Pick<typeof roomManager, "leaveAccount"> = roomManager,
) {
  events.onSanctioned(({ userId, type, reason, expiresAt }) => {
    sendToAccount(userId, {
      type: "sanction_received",
      payload: { sanctionType: type, reason, expiresAt: expiresAt?.getTime() ?? null },
    });
    if (type !== "BAN") return;
    closeAccountSockets(userId, POLICY_VIOLATION, BANNED);
    for (const playerId of rooms.leaveAccount(userId)) {
      closeSocket(playerId, POLICY_VIOLATION, BANNED);
    }
  });
}

export function notifySubmissionReviews(events: SubmissionEvents = submissionEvents) {
  events.onReviewed(({ id, authorId, name, status, comment }) =>
    sendToAccount(authorId, {
      type: "submission_reviewed",
      payload: { submissionId: id, name, status, comment },
    }),
  );
}
