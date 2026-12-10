import { expect, test } from "bun:test";
import type { WSContext } from "hono/ws";
import { createModerationEvents } from "../modules/moderation/events";
import { createSubmissionEvents } from "../modules/submissions/events";
import { registerAccountSocket, releaseAccountSocket } from "./account-sockets";
import { enforceSanctions, notifySubmissionReviews } from "./moderation-notices";
import type { AccountServerMessage } from "./protocol";
import { registerSocket, releaseSocket } from "./sockets";

function fakeSocket() {
  const messages: AccountServerMessage[] = [];
  const closed: number[] = [];
  const ws = {
    raw: {},
    send: (data: string) => messages.push(JSON.parse(data) as AccountServerMessage),
    close: (code: number) => closed.push(code),
  } as unknown as WSContext;
  return { ws, messages, closed };
}

const sanction = {
  id: "s1",
  userId: "carole",
  authorId: "modo",
  reason: "Triche",
  createdAt: new Date(),
};

test("un ban notifie le compte, ferme ses connexions et le retire de ses salles", () => {
  const events = createModerationEvents();
  const left: string[] = [];
  enforceSanctions(events, {
    leaveAccount: (userId) => {
      left.push(userId);
      return ["player-1"];
    },
  });
  const account = fakeSocket();
  const room = fakeSocket();
  registerAccountSocket("carole", account.ws);
  registerSocket("player-1", room.ws);

  events.sanctioned({ ...sanction, type: "BAN", expiresAt: new Date(5_000) });

  expect(account.messages).toEqual([
    {
      type: "sanction_received",
      payload: { sanctionType: "BAN", reason: "Triche", expiresAt: 5_000 },
    },
  ]);
  expect(account.closed).toEqual([1008]);
  expect(room.closed).toEqual([1008]);
  expect(left).toEqual(["carole"]);
  releaseAccountSocket("carole", account.ws);
  releaseSocket("player-1", room.ws);
});

test("un avertissement notifie sans rien fermer", () => {
  const events = createModerationEvents();
  enforceSanctions(events, { leaveAccount: () => [] });
  const account = fakeSocket();
  registerAccountSocket("carole", account.ws);
  events.sanctioned({ ...sanction, type: "WARNING", expiresAt: null });
  expect(account.messages).toHaveLength(1);
  expect(account.closed).toEqual([]);
  releaseAccountSocket("carole", account.ws);
});

test("l'auteur d'une proposition reçoit la décision", () => {
  const events = createSubmissionEvents();
  notifySubmissionReviews(events);
  const author = fakeSocket();
  registerAccountSocket("auteur", author.ws);
  events.reviewed({
    id: "sub",
    authorId: "auteur",
    name: "Chat",
    status: "REJECTED",
    comment: "Bruit",
  });
  expect(author.messages).toEqual([
    {
      type: "submission_reviewed",
      payload: { submissionId: "sub", name: "Chat", status: "REJECTED", comment: "Bruit" },
    },
  ]);
  releaseAccountSocket("auteur", author.ws);
});
