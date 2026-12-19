import { upgradeWebSocket, websocket } from "@hono/bun";
import { type Span, SpanStatusCode } from "@opentelemetry/api";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import type { Session } from "../game/runtime/room";
import { isWatchable } from "../game/runtime/spectator-membership";
import { errorBody } from "../http/errors";
import { rejectForeignOrigin } from "../http/middlewares/origin-check";
import { instruments } from "../infra/metrics";
import { errorReporter } from "../infra/sentry";
import { telemetryAttributes } from "../infra/telemetry";
import { env } from "../lib/env";
import { limits } from "../lib/limits";
import { logger } from "../lib/logger";
import { roomManager } from "../modules/rooms/manager";
import { voiceService } from "../modules/voice/service";
import { spectatorsUpdated } from "./audience-messages";
import { dispatchCommand } from "./command-dispatch";
import { messageQuota } from "./message-quota";
import { countRateLimitedMessage, traceMessage } from "./message-telemetry";
import { parseClientMessage } from "./protocol";
import { forwardRoomEvents } from "./room-broadcast";
import { phaseMessages, playersUpdated, settingsUpdated, voiceState } from "./room-messages";
import { registerSocket, releaseSocket, send, sendError } from "./sockets";

export const POLICY_VIOLATION = 1008;
export const REJOIN_TIMEOUT_MS = 10_000;

forwardRoomEvents();

export const websocketHandler = {
  ...websocket,
  idleTimeout: 60,
  sendPings: true,
  maxPayloadLength: limits.wsPayloadMaxBytes,
};

export const wsRoutes = new Hono<{ Variables: { session: Session } }>().get(
  "/ws",
  rejectForeignOrigin(() => env.frontOrigin),
  async (c, next) => {
    if (c.req.query("rejoin") === undefined) {
      const session = roomManager.connect(c.req.query("token") ?? "");
      if (!session) {
        return c.json(errorBody("INVALID_TOKEN", "Token absent, invalide ou expiré"), 401);
      }
      c.set("session", session);
    }
    await next();
  },
  upgradeWebSocket((c) => {
    let session: Session | undefined = c.get("session");
    let log = logger.child({});
    let spanAttributes: Record<string, string> = {};
    let rejoinTimer: ReturnType<typeof setTimeout> | undefined;
    const withinQuota = messageQuota(limits.wsMessages);

    function bind(next: Session, ws: WSContext) {
      clearTimeout(rejoinTimer);
      session = next;
      const { code, playerId } = next;
      log = logger.child({ clientId: playerId, roomCode: code });
      spanAttributes = {
        [telemetryAttributes.roomCode]: code,
        [telemetryAttributes.playerId]: playerId,
      };
      const previous = registerSocket(playerId, ws);
      if (previous && previous.raw !== ws.raw) previous.close(1000, "Replaced by a new connection");
      instruments().connectedPlayers.add(1);
      log.info("WebSocket connected");
      send(ws, { type: "welcome", payload: { clientId: playerId } });
      const room = roomManager.get(code);
      if (!room) return;
      send(ws, playersUpdated(room));
      send(ws, settingsUpdated(room));
      if (voiceService.available) send(ws, voiceState(room));
      if (isWatchable(room)) send(ws, spectatorsUpdated(room));
      if (room.game.phase === "lobby") return;
      for (const message of phaseMessages(room, playerId)) send(ws, message);
    }

    function rejoin(ws: WSContext, code: string, sessionToken: string) {
      const rejoined = roomManager.rejoin(code, sessionToken);
      if (!rejoined) {
        sendError(ws, "INVALID_SESSION", "Session absente, invalide ou expirée");
        ws.close(POLICY_VIOLATION, "Invalid session");
        return;
      }
      bind(rejoined, ws);
    }

    function receive(
      data: unknown,
      ws: WSContext,
      span: Span,
    ): { type: string; settled?: Promise<void> } {
      const { code, playerId } = session ?? { code: "", playerId: "" };
      const raw = typeof data === "string" ? data : Buffer.from(data as ArrayBuffer);
      const result = parseClientMessage(raw);
      if (!result.ok) {
        log.warn({ errorCode: result.code }, "Invalid WebSocket message");
        sendError(ws, result.code, result.message);
        return { type: "invalid" };
      }

      const { type } = result.message;
      if (!session) {
        if (result.message.type === "rejoin") {
          rejoin(ws, result.message.payload.code, result.message.payload.sessionToken);
        } else {
          sendError(ws, "INVALID_SESSION", "Envoie `rejoin` avant tout autre message");
          ws.close(POLICY_VIOLATION, "Rejoin required");
        }
        return { type };
      }
      const current = session;
      const fail = (err: unknown) => {
        log.error({ err, type }, "WebSocket message failed");
        errorReporter.capture(err, { clientId: playerId, roomCode: code, messageType: type });
        span.recordException(err as Error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        sendError(ws, "INTERNAL_ERROR", "Erreur interne");
      };
      try {
        return { type, settled: dispatchCommand(result.message, ws, current, log)?.catch(fail) };
      } catch (err) {
        fail(err);
        return { type };
      }
    }

    return {
      onOpen(_event, ws) {
        if (session) {
          bind(session, ws);
          return;
        }
        rejoinTimer = setTimeout(
          () => ws.close(POLICY_VIOLATION, "Rejoin timeout"),
          REJOIN_TIMEOUT_MS,
        );
        rejoinTimer.unref();
      },

      onMessage(event, ws) {
        if (!withinQuota()) {
          countRateLimitedMessage();
          ws.close(POLICY_VIOLATION, "Too many messages");
          return;
        }
        traceMessage(spanAttributes, (span) => receive(event.data, ws, span));
      },

      onClose(event, ws) {
        clearTimeout(rejoinTimer);
        if (!session) return;
        const { code, playerId } = session;
        log.info({ closeCode: event.code }, "WebSocket disconnected");
        instruments().connectedPlayers.add(-1);
        if (!releaseSocket(playerId, ws)) return;
        roomManager.disconnect(code, playerId);
      },
    };
  }),
  (c) => {
    const session = c.get("session");
    if (session) roomManager.leave(session.code, session.playerId);
    return c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426);
  },
);
