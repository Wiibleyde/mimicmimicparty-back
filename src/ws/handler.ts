import { upgradeWebSocket, websocket } from "@hono/bun";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { errorBody } from "../http/errors";
import { parseClientMessage, type ServerMessage, serialize } from "./protocol";

function send(ws: WSContext, message: ServerMessage) {
  ws.send(serialize(message));
}

export const websocketHandler = { ...websocket, idleTimeout: 60, sendPings: true };

export const wsRoutes = new Hono().get(
  "/ws",
  upgradeWebSocket(() => {
    const clientId = crypto.randomUUID();

    return {
      onOpen(_event, ws) {
        send(ws, { type: "welcome", payload: { clientId } });
      },

      onMessage(event, ws) {
        const raw =
          typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer);
        const result = parseClientMessage(raw);
        if (!result.ok) {
          send(ws, { type: "error", payload: { code: result.code, message: result.message } });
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
    };
  }),
  (c) => c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426),
);
