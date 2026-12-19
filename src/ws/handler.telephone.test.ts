import { describe, expect, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { instantWheel, openClientInRoom, useWsServer } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

async function nextOfType<T extends ServerMessage["type"]>(
  next: () => Promise<ServerMessage>,
  type: T,
): Promise<Extract<ServerMessage, { type: T }>> {
  const message = await next();
  return message.type === type
    ? (message as Extract<ServerMessage, { type: T }>)
    : nextOfType(next, type);
}

describe("serveur WebSocket : Téléphone arabe", () => {
  useWsServer();

  test("diffuse la chaîne, le joueur actif et ce qu'il doit écouter", async () => {
    const host = roomManager.create("Zoé");
    const zoe = await openClientInRoom(host.token);
    for (const name of ["Yann", "Xavier"]) {
      const guest = roomManager.join(host.room.code, name);
      if (!guest.ok) throw new Error(guest.code);
      roomManager.setLobbyReady(host.room.code, guest.playerId, true);
    }
    zoe.ws.send(JSON.stringify({ type: "update_settings", payload: { mode: "telephone" } }));
    const settings = await nextOfType(zoe.next, "settings_updated");
    expect(settings.payload).toEqual({
      packIds: [],
      mode: "telephone",
      voiceChatMode: "between_rounds",
    });

    instantWheel(host.room);
    zoe.ws.send(JSON.stringify({ type: "start_game" }));
    const wheel = await nextOfType(zoe.next, "phase_changed");
    const order = host.room.game.round?.chain?.order ?? [];
    expect(wheel.payload.round).toMatchObject({
      mode: "telephone",
      chain: {
        activePlayerId: null,
        sourceUrl: null,
        links: order.map((playerId) => ({ playerId, status: "waiting", takeUrl: null })),
      },
    });

    const loading = await nextOfType(zoe.next, "phase_changed");
    const soundId = loading.payload.round?.soundId;
    expect(loading.payload).toMatchObject({
      phase: "loading",
      round: {
        chain: {
          activePlayerId: order[0],
          sourceUrl: `/sounds/${soundId}/playback.mp3`,
          links: [{ playerId: order[0], sourcePlayerId: null, status: "active" }, {}, {}],
        },
      },
    });
    expect((await nextOfType(zoe.next, "ready_progress")).payload).toMatchObject({
      ready: 0,
      total: 1,
    });
  });
});
