import { upgradeWebSocket, websocket } from "@hono/bun";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { type Room, roomManager } from "../game/runtime/room-manager";
import { errorBody } from "../lib/errors";
import { type ErrorCode, parseClientMessage, type ServerMessage, serialize } from "./protocol";

function send(ws: WSContext, message: ServerMessage) {
  ws.send(serialize(message));
}

const joinErrorMessages: Record<string, string> = {
  ROOM_NOT_FOUND: "Aucune salle ne correspond à ce code",
  ROOM_FULL: "La salle est pleine",
  NICKNAME_TAKEN: "Ce pseudo est déjà pris dans la salle",
  ALREADY_IN_ROOM: "Tu es déjà dans une salle",
};

function sendError(ws: WSContext, code: ErrorCode, message = joinErrorMessages[code] ?? code) {
  send(ws, { type: "error", payload: { code, message } });
}

export const websocketHandler = { ...websocket, idleTimeout: 60, sendPings: true };

export const wsRoutes = new Hono().get(
  "/ws",
  upgradeWebSocket(() => {
    const clientId = crypto.randomUUID();
    let roomCode: string | undefined;

    function enterRoom(ws: WSContext, room: Room) {
      roomCode = room.code;
      send(ws, {
        type: "room_joined",
        payload: {
          code: room.code,
          playerId: clientId,
          hostId: room.hostId,
          players: room.players,
        },
      });
    }

    return {
      onOpen(_event, ws) {
        send(ws, { type: "welcome", payload: { clientId } });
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
          case "create_room": {
            if (roomCode) {
              sendError(ws, "ALREADY_IN_ROOM");
              break;
            }
            enterRoom(ws, roomManager.create({ id: clientId, nickname: message.payload.nickname }));
            break;
          }
          case "join_room": {
            if (roomCode) {
              sendError(ws, "ALREADY_IN_ROOM");
              break;
            }
            const { code, nickname } = message.payload;
            const joined = roomManager.join(code, { id: clientId, nickname });
            if (!joined.ok) {
              sendError(ws, joined.code);
              break;
            }
            enterRoom(ws, joined.room);
            break;
          }
        }
      },

      onClose() {
        if (roomCode) roomManager.leave(roomCode, clientId);
      },
    };
  }),
  (c) => c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426),
);
