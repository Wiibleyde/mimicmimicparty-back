import { describe, expect, spyOn, test } from "bun:test";
import { soundPool } from "../modules/packs/sound-pool";
import { roomManager } from "../modules/rooms/manager";
import { openClientInRoom, useWsServer } from "./handler-fixtures";

describe("serveur WebSocket : packs de la partie", () => {
  useWsServer();

  test("refuse un pack payant et laisse la salle dans le lobby", async () => {
    const host = roomManager.create("Quentin");
    const quentin = await openClientInRoom(host.token);
    const resolve = spyOn(soundPool, "resolve").mockResolvedValueOnce({
      ok: false,
      code: "PACK_LOCKED",
    });

    quentin.ws.send(JSON.stringify({ type: "start_game", payload: { packIds: ["shop-pack"] } }));
    expect(await quentin.next()).toEqual({
      type: "error",
      payload: {
        code: "PACK_LOCKED",
        message: "Un des packs choisis est payant, il n'est pas encore jouable",
      },
    });
    expect(resolve).toHaveBeenCalledWith(["shop-pack"]);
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

    rosa.ws.send(JSON.stringify({ type: "start_game", payload: { packIds: ["small"] } }));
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
