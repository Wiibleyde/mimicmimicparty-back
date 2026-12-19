import { describe, expect, spyOn, test } from "bun:test";
import { errorReporter } from "../infra/sentry";
import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { catalog, closeCodeAfter, openClientInRoom, useWsServer } from "./handler-fixtures";
import { POLICY_VIOLATION } from "./sockets";

describe("serveur WebSocket", () => {
  useWsServer();

  test("ferme la connexion d'un client qui dépasse son quota de messages", async () => {
    const code = await closeCodeAfter((client) => {
      for (let i = 0; i <= limits.wsMessages.max; i++) {
        client.send(JSON.stringify({ type: "ping", payload: { ts: i } }));
      }
    });
    expect(code).toBe(POLICY_VIOLATION);
  });

  test("ferme la connexion sur un message trop volumineux", async () => {
    const code = await closeCodeAfter((client) => {
      client.send("x".repeat(limits.wsPayloadMaxBytes + 1));
    });
    expect([1006, 1009]).toContain(code);
  });

  test("remonte à Sentry une erreur de traitement sans fermer la connexion", async () => {
    const host = roomManager.create("Oscar");
    const oscar = await openClientInRoom(host.token);
    const capture = spyOn(errorReporter, "capture");
    const start = spyOn(roomManager, "start").mockImplementationOnce(() => {
      throw new Error("kaboom");
    });

    oscar.ws.send(JSON.stringify({ type: "start_game" }));
    oscar.ws.send(JSON.stringify({ type: "ping", payload: { ts: 1 } }));
    expect(await oscar.next()).toEqual({
      type: "error",
      payload: { code: "INTERNAL_ERROR", message: "Erreur interne" },
    });
    expect(await oscar.next()).toMatchObject({ type: "pong", payload: { ts: 1 } });
    expect(capture).toHaveBeenCalledWith(expect.any(Error), {
      clientId: host.playerId,
      roomCode: host.room.code,
      messageType: "start_game",
    });

    capture.mockRestore();
    start.mockRestore();
    oscar.ws.close();
  });

  test("remonte à Sentry l'échec de la lecture du catalogue au lancement", async () => {
    const host = roomManager.create("Peggy");
    const peggy = await openClientInRoom(host.token);
    const capture = spyOn(errorReporter, "capture");
    catalog.mockRejectedValueOnce(new Error("database down"));

    peggy.ws.send(JSON.stringify({ type: "start_game" }));
    expect(await peggy.next()).toEqual({
      type: "error",
      payload: { code: "INTERNAL_ERROR", message: "Erreur interne" },
    });
    expect(capture).toHaveBeenCalledWith(expect.any(Error), {
      clientId: host.playerId,
      roomCode: host.room.code,
      messageType: "start_game",
    });
    expect(roomManager.get(host.room.code)?.game.phase).toBe("lobby");

    capture.mockRestore();
    peggy.ws.close();
  });
});
