import type { WSContext } from "hono/ws";
import type { Room } from "../game/runtime/room";
import { type ErrorCode, type ServerMessage, serialize } from "./protocol";

export const POLICY_VIOLATION = 1008;
export const REJOIN_TIMEOUT_MS = 10_000;

const socketsByPlayer = new Map<string, WSContext>();

export function send(ws: WSContext, message: ServerMessage) {
  ws.send(serialize(message));
}

export function sendError(ws: WSContext, code: ErrorCode, message: string) {
  send(ws, { type: "error", payload: { code, message } });
}

export function broadcast(room: Room, message: ServerMessage) {
  for (const { id } of room.players) sendTo(id, message);
}

export function sendTo(playerId: string, message: ServerMessage) {
  const ws = socketsByPlayer.get(playerId);
  if (ws) send(ws, message);
}

export function registerSocket(playerId: string, ws: WSContext): WSContext | undefined {
  const previous = socketsByPlayer.get(playerId);
  socketsByPlayer.set(playerId, ws);
  return previous;
}

export function releaseSocket(playerId: string, ws: WSContext): boolean {
  if (socketsByPlayer.get(playerId)?.raw !== ws.raw) return false;
  socketsByPlayer.delete(playerId);
  return true;
}

export function closeSocket(playerId: string, code: number, reason: string) {
  socketsByPlayer.get(playerId)?.close(code, reason);
}
