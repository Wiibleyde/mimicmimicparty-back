import { roomManager } from "../modules/rooms/manager";
import { waitFor } from "../testing/wait-for";
import { server } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

export function publicVoteRoom(guests = ["Bob"]) {
  const { room, playerId: hostId, token } = roomManager.create("Alice");
  roomManager.updateSettings(room.code, hostId, { mode: "public_vote" });
  const guestIds = guests.map((name) => {
    const guest = roomManager.join(room.code, name);
    if (!guest.ok) throw new Error(guest.code);
    roomManager.setLobbyReady(room.code, guest.playerId, true);
    return guest.playerId;
  });
  return { room, hostId, token, guestIds };
}

export async function openAudience(handshake: unknown) {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws/watch`);
  const messages: ServerMessage[] = [];
  let closeCode: number | undefined;
  ws.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
  ws.onclose = (event) => {
    closeCode = event.code;
  };
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  const send = (message: unknown) => ws.send(JSON.stringify(message));
  send(handshake);

  function all<T extends ServerMessage["type"]>(type: T) {
    return messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  }
  return {
    ws,
    send,
    messages,
    all,
    closed: async () => {
      await waitFor(() => closeCode !== undefined);
      return closeCode;
    },
    waitForType: async <T extends ServerMessage["type"]>(type: T, count = 1) => {
      await waitFor(() => all(type).length >= count);
      return all(type).at(-1) as Extract<ServerMessage, { type: T }>;
    },
  };
}

export function watch(code: string) {
  const watched = roomManager.watch(code);
  if (!watched.ok) throw new Error(watched.code);
  const { sessionToken, spectator } = watched;
  const rejoin = { type: "rejoin", payload: { code, sessionToken } };
  return { spectator, sessionToken, open: () => openAudience(rejoin) };
}
