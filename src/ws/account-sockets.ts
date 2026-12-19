import type { WSContext } from "hono/ws";
import { limits } from "../lib/limits";
import { type AccountServerMessage, serialize } from "./protocol";
import { POLICY_VIOLATION } from "./sockets";

const socketsByAccount = new Map<string, Set<WSContext>>();

export function sendAccount(ws: WSContext, message: AccountServerMessage) {
  ws.send(serialize(message));
}

export function sendToAccount(userId: string, message: AccountServerMessage) {
  for (const ws of socketsByAccount.get(userId) ?? []) sendAccount(ws, message);
}

export function registerAccountSocket(userId: string, ws: WSContext) {
  const sockets = socketsByAccount.get(userId) ?? new Set();
  sockets.add(ws);
  socketsByAccount.set(userId, sockets);
  for (const oldest of sockets) {
    if (sockets.size <= limits.accountSocketsMax) break;
    sockets.delete(oldest);
    oldest.close(POLICY_VIOLATION, "Too many connections");
  }
}

export function releaseAccountSocket(userId: string, ws: WSContext) {
  const sockets = socketsByAccount.get(userId);
  if (!sockets) return;
  for (const socket of sockets) if (socket.raw === ws.raw) sockets.delete(socket);
  if (sockets.size === 0) socketsByAccount.delete(userId);
}

export function closeAccountSockets(userId: string, code: number, reason: string) {
  for (const ws of socketsByAccount.get(userId) ?? []) ws.close(code, reason);
}
