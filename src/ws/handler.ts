import type { WebSocketHandler } from "bun";
import { parseClientMessage, type ServerMessage, serialize } from "./protocol";

export type SocketData = { clientId: string };

function send(ws: Bun.ServerWebSocket<SocketData>, message: ServerMessage) {
  ws.send(serialize(message));
}

export const websocketHandler: WebSocketHandler<SocketData> = {
  // Ping/pong au niveau protocole : Bun envoie des pings et ferme les connexions inactives.
  idleTimeout: 60,
  sendPings: true,

  open(ws) {
    send(ws, { type: "welcome", payload: { clientId: ws.data.clientId } });
  },

  message(ws, raw) {
    const result = parseClientMessage(raw);
    if (!result.ok) {
      send(ws, { type: "error", payload: { code: result.code, message: result.message } });
      return;
    }

    const { message } = result;
    switch (message.type) {
      case "ping":
        // Heartbeat applicatif : le client mesure la latence et détecte une connexion morte.
        send(ws, { type: "pong", payload: { ts: message.payload.ts } });
        break;
      case "echo":
        send(ws, { type: "echo", payload: { text: message.payload.text } });
        break;
    }
  },
};
