import type { WSContext } from "hono/ws";
import type { Room } from "../game/runtime/room";
import { type ServerMessage, serialize } from "./protocol";

const socketsByRoom = new Map<string, Map<string, WSContext>>();

export function registerAudienceSocket(code: string, memberId: string, ws: WSContext) {
  const sockets = socketsByRoom.get(code) ?? new Map<string, WSContext>();
  const previous = sockets.get(memberId);
  socketsByRoom.set(code, sockets.set(memberId, ws));
  return previous;
}

export function releaseAudienceSocket(code: string, memberId: string, ws: WSContext): boolean {
  const sockets = socketsByRoom.get(code);
  if (sockets?.get(memberId)?.raw !== ws.raw) return false;
  sockets?.delete(memberId);
  if (sockets?.size === 0) socketsByRoom.delete(code);
  return true;
}

export function broadcastAudience(room: Room, message: ServerMessage) {
  const sockets = socketsByRoom.get(room.code);
  if (!sockets) return;
  const data = serialize(message);
  for (const ws of sockets.values()) ws.send(data);
}

export function audienceSockets(code: string): WSContext[] {
  return [...(socketsByRoom.get(code)?.values() ?? [])];
}
