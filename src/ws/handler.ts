import { upgradeWebSocket, websocket } from "@hono/bun";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { roomManager, type Session } from "../game/runtime/room-manager";
import { errorBody } from "../lib/errors";
import { type ErrorCode, parseClientMessage, type ServerMessage, serialize } from "./protocol";

function send(ws: WSContext, message: ServerMessage) {
  ws.send(serialize(message));
}

function sendError(ws: WSContext, code: ErrorCode, message: string) {
  send(ws, { type: "error", payload: { code, message } });
}

export const websocketHandler = { ...websocket, idleTimeout: 60, sendPings: true };

export const wsRoutes = new Hono<{ Variables: { session: Session } }>().get(
  "/ws",
  async (c, next) => {
    const session = roomManager.connect(c.req.query("token") ?? "");
    if (!session) {
      return c.json(errorBody("INVALID_TOKEN", "Token absent, invalide ou expiré"), 401);
    }
    c.set("session", session);
    await next();
  },
  upgradeWebSocket((c) => {
    const { code, playerId } = c.get("session");

    return {
      onOpen(_event, ws) {
        send(ws, { type: "welcome", payload: { clientId: playerId } });
      },

      onMessage(event, ws) {
        const raw =
          typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer);
        const result = parseClientMessage(raw);
        if (!result.ok) {
          sendError(ws, result.code, result.message);
          return;
        }

        const { message } = result;
        switch (message.type) {
          case "ping":
            send(ws, { type: "pong", payload: { ts: message.payload.ts } });
            break;
          case "echo":
            send(ws, { type: "echo", payload: { text: message.payload.text } });
            break;
        }
      },

      onClose() {
        roomManager.leave(code, playerId);
      },
    };
  }),
  (c) => {
    const { code, playerId } = c.get("session");
    roomManager.leave(code, playerId);
    return c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426);
  },
);
