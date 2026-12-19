import { describe, expect, spyOn, test } from "bun:test";
import { soundPool } from "../modules/packs/sound-pool";
import { roomManager } from "../modules/rooms/manager";
import { openClient, openClientInRoom, useWsServer } from "./handler-fixtures";
import type { ServerMessage } from "./protocol";

async function nextAfterPlayers(next: () => Promise<ServerMessage>): Promise<ServerMessage> {
  const message = await next();
  return message.type === "players_updated" ? nextAfterPlayers(next) : message;
}

describe("serveur WebSocket : packs de la partie", () => {
  useWsServer();

  test("diffuse les packs choisis par l'hôte à toute la salle et aux arrivants", async () => {
    const host = roomManager.create("Paul");
    const paul = await openClientInRoom(host.token);
    const guest = roomManager.join(host.room.code, "Iris");
    if (!guest.ok) throw new Error(guest.code);
    const iris = await openClientInRoom(guest.token);

    paul.ws.send(JSON.stringify({ type: "update_settings", payload: { packIds: ["a", "b"] } }));
    const selected: ServerMessage = {
      type: "settings_updated",
      payload: { packIds: ["a", "b"], mode: "classic", voiceChatMode: "between_rounds" },
    };
    expect(await nextAfterPlayers(paul.next)).toEqual(selected);
    expect(await nextAfterPlayers(iris.next)).toEqual(selected);

    iris.ws.send(JSON.stringify({ type: "update_settings", payload: { packIds: [] } }));
    expect(await nextAfterPlayers(iris.next)).toEqual({
      type: "error",
      payload: { code: "NOT_HOST", message: "Seul l'hôte peut changer les réglages de la partie" },
    });

    const late = roomManager.join(host.room.code, "Jade");
    if (!late.ok) throw new Error(late.code);
    const jade = await openClient(late.token);
    expect(await jade.next()).toMatchObject({ type: "welcome" });
    expect(await nextAfterPlayers(jade.next)).toEqual(selected);
    for (const client of [paul, iris, jade]) client.ws.close();
  });

  test("refuse un pack de la boutique non obtenu et laisse la salle dans le lobby", async () => {
    const host = roomManager.create("Quentin");
    const quentin = await openClientInRoom(host.token);
    const resolve = spyOn(soundPool, "resolve").mockResolvedValueOnce({
      ok: false,
      code: "PACK_LOCKED",
    });

    quentin.ws.send(
      JSON.stringify({ type: "update_settings", payload: { packIds: ["shop-pack"] } }),
    );
    expect(await quentin.next()).toMatchObject({ type: "settings_updated" });
    quentin.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await quentin.next()).toEqual({
      type: "error",
      payload: {
        code: "PACK_LOCKED",
        message: "Un des packs choisis vient de la boutique : l'hôte doit d'abord l'obtenir",
      },
    });
    expect(resolve).toHaveBeenCalledWith(["shop-pack"], null);
    expect(host.room.game.phase).toBe("lobby");
    resolve.mockRestore();
    quentin.ws.close();
  });

  test("précise que les packs choisis sont trop petits", async () => {
    const host = roomManager.create("Rosa");
    const rosa = await openClientInRoom(host.token);
    const resolve = spyOn(soundPool, "resolve").mockResolvedValueOnce({
      ok: true,
      soundIds: ["sound-a"],
    });

    rosa.ws.send(JSON.stringify({ type: "update_settings", payload: { packIds: ["small"] } }));
    expect(await rosa.next()).toMatchObject({ type: "settings_updated" });
    rosa.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await rosa.next()).toEqual({
      type: "error",
      payload: {
        code: "NOT_ENOUGH_SOUNDS",
        message: "Pas assez de sons actifs dans les packs choisis : 1 pour 3 nécessaires",
      },
    });
    resolve.mockRestore();
    rosa.ws.close();
  });
});
