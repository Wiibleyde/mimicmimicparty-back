import { upgradeWebSocket } from "@hono/bun";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { errorBody } from "../http/errors";
import { rejectForeignOrigin } from "../http/middlewares/origin-check";
import { env } from "../lib/env";
import { limits } from "../lib/limits";
import { logger } from "../lib/logger";
import { roomManager } from "../modules/rooms/manager";
import { forwardAudienceEvents } from "./audience-broadcast";
import { audienceSnapshot } from "./audience-messages";
import { parseAudienceMessage } from "./audience-parser";
import { registerAudienceSocket, releaseAudienceSocket } from "./audience-sockets";
import { voteErrors } from "./error-messages";
import { POLICY_VIOLATION, REJOIN_TIMEOUT_MS } from "./handler";
import { messageQuota } from "./message-quota";
import { countRateLimitedMessage } from "./message-telemetry";
import type { AudienceClientMessage } from "./protocol";
import { send, sendError } from "./sockets";
import { voteRecorded } from "./vote-messages";

type Member = { code: string; id: string; role: "spectator" | "overlay" };

forwardAudienceEvents(POLICY_VIOLATION);

function admit(message: AudienceClientMessage): Member | undefined {
  if (message.type === "overlay") {
    const { code, token } = message.payload;
    const id = roomManager.connectOverlay(code, token);
    return id ? { code, id, role: "overlay" } : undefined;
  }
  if (message.type !== "rejoin") return undefined;
  const { code, sessionToken } = message.payload;
  const spectator = roomManager.connectSpectator(code, sessionToken);
  return spectator && { code, id: spectator.id, role: "spectator" };
}

function leave({ code, id, role }: Member) {
  if (role === "overlay") roomManager.disconnectOverlay(code, id);
  else roomManager.disconnectSpectator(code, id);
}

function sendRecordedVote({ code, id }: Member, ws: WSContext) {
  const room = roomManager.get(code);
  const recorded = room && voteRecorded(room, id);
  if (recorded) send(ws, recorded);
}

function vote(
  member: Member,
  { roundId, targetPlayerId }: Extract<AudienceClientMessage, { type: "vote" }>["payload"],
  ws: WSContext,
) {
  const voted = roomManager.vote(member.code, member.id, roundId, targetPlayerId);
  if (voted.ok) sendRecordedVote(member, ws);
  else sendError(ws, voted.code, voteErrors[voted.code]);
}

export const audienceWsRoutes = new Hono().get(
  "/ws/watch",
  rejectForeignOrigin(() => env.frontOrigin),
  upgradeWebSocket(() => {
    let member: Member | undefined;
    let admissionTimer: ReturnType<typeof setTimeout> | undefined;
    const withinQuota = messageQuota(limits.audienceMessages);

    function bind(next: Member, ws: WSContext) {
      clearTimeout(admissionTimer);
      member = next;
      const previous = registerAudienceSocket(next.code, next.id, ws);
      if (previous && previous.raw !== ws.raw) previous.close(1000, "Replaced by a new connection");
      logger.info({ clientId: next.id, roomCode: next.code }, "Audience WebSocket connected");
      send(ws, { type: "welcome", payload: { clientId: next.id } });
      const room = roomManager.get(next.code);
      if (!room) return;
      for (const message of audienceSnapshot(room)) send(ws, message);
      sendRecordedVote(next, ws);
    }

    return {
      onOpen(_event, ws) {
        admissionTimer = setTimeout(
          () => ws.close(POLICY_VIOLATION, "Rejoin timeout"),
          REJOIN_TIMEOUT_MS,
        );
        admissionTimer.unref();
      },

      onMessage(event, ws) {
        if (!withinQuota()) {
          countRateLimitedMessage();
          ws.close(POLICY_VIOLATION, "Too many messages");
          return;
        }
        const message = parseAudienceMessage(String(event.data));
        if (!member) {
          const admitted = message && admit(message);
          if (admitted) return bind(admitted, ws);
          sendError(ws, "INVALID_SESSION", "Session absente, invalide ou expirée");
          ws.close(POLICY_VIOLATION, "Invalid session");
          return;
        }
        if (message?.type === "ping") {
          send(ws, { type: "pong", payload: { ts: message.payload.ts, serverTs: Date.now() } });
        } else if (message?.type === "vote" && member.role === "spectator") {
          vote(member, message.payload, ws);
        } else {
          sendError(
            ws,
            "INVALID_MESSAGE",
            "Message refusé : le public peut seulement voter, et un overlay seulement afficher",
          );
        }
      },

      onClose(_event, ws) {
        clearTimeout(admissionTimer);
        if (!member || !releaseAudienceSocket(member.code, member.id, ws)) return;
        logger.info({ clientId: member.id, roomCode: member.code }, "Audience WebSocket closed");
        leave(member);
      },
    };
  }),
  (c) => c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426),
);
