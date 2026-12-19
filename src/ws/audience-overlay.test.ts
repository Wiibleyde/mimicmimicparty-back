import { describe, expect, test } from "bun:test";
import { app } from "../http/app";
import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { waitFor } from "../testing/wait-for";
import { openAudience, publicVoteRoom } from "./audience-fixtures";
import { useWsServer } from "./handler-fixtures";

const overlay = (code: string, token: string) =>
  openAudience({ type: "overlay", payload: { code, token } });

describe("overlay du stream", () => {
  useWsServer();

  test("le jeton n'est donné qu'à l'hôte", async () => {
    const host = roomManager.create("Alice");
    const bob = roomManager.join(host.room.code, "Bob");
    if (!bob.ok) throw new Error(bob.code);
    const get = (sessionToken: string) =>
      app.request(`/rooms/${host.room.code}/overlay`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
    const res = await get(host.sessionToken);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: host.room.overlay.token });
    expect((await get(bob.sessionToken)).status).toBe(403);
    expect((await get("invalide")).status).toBe(401);
  });

  test("suit la salle sans compter comme spectateur ni pouvoir voter", async () => {
    const { room } = publicVoteRoom();
    const client = await overlay(room.code, room.overlay.token);
    expect((await client.waitForType("phase_changed")).payload.phase).toBe("lobby");
    expect((await client.waitForType("spectators_updated")).payload.count).toBe(0);

    client.send({ type: "vote", payload: { roundId: "r", targetPlayerId: "p" } });
    client.send({ type: "start_game" });
    await client.waitForType("error", 2);
    expect(client.all("error").map((m) => m.payload.code)).toEqual([
      "INVALID_MESSAGE",
      "INVALID_MESSAGE",
    ]);
    client.ws.close();
  });

  test("refuse un mauvais jeton et limite les overlays ouverts par salle", async () => {
    const { room } = publicVoteRoom();
    const wrong = await overlay(room.code, "invalide");
    expect((await wrong.waitForType("error")).payload.code).toBe("INVALID_SESSION");
    expect(await wrong.closed()).toBe(1008);

    const opened = await Promise.all(
      Array.from({ length: limits.overlaysMax }, () => overlay(room.code, room.overlay.token)),
    );
    await waitFor(() => room.overlay.connectedIds.size === limits.overlaysMax);
    const refused = await overlay(room.code, room.overlay.token);
    expect(await refused.closed()).toBe(1008);

    opened[0]?.ws.close();
    await waitFor(() => room.overlay.connectedIds.size === limits.overlaysMax - 1);
    const next = await overlay(room.code, room.overlay.token);
    await next.waitForType("welcome");
    for (const { ws } of [...opened, next]) ws.close();
  });
});
