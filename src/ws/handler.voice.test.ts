import { afterEach, describe, expect, test } from "bun:test";
import { roomManager } from "../modules/rooms/manager";
import { voiceService } from "../modules/voice/service";
import { openClient, useWsServer } from "./handler-fixtures";

describe("serveur WebSocket : chat vocal", () => {
  useWsServer();
  afterEach(() => {
    voiceService.available = false;
  });

  test("annonce si la parole est ouverte, à l'arrivée et au changement de réglage", async () => {
    voiceService.available = true;
    const client = await openClient(roomManager.create("Vera").token);
    await client.next();
    await client.next();
    await client.next();
    expect(await client.next()).toEqual({
      type: "voice_state",
      payload: { open: true, cameraPlayerId: null },
    });
    expect(await client.next()).toMatchObject({ type: "phase_changed" });

    const change = { type: "update_settings", payload: { voiceChatMode: "off" } };
    client.ws.send(JSON.stringify(change));
    expect(await client.next()).toEqual({
      type: "settings_updated",
      payload: { packIds: [], mode: "classic", voiceChatMode: "off" },
    });
    expect(await client.next()).toEqual({
      type: "voice_state",
      payload: { open: false, cameraPlayerId: null },
    });
    client.ws.close();
  });

  test("partage l'état de la caméra avec la salle", async () => {
    const client = await openClient(roomManager.create("Vik").token);
    for (let i = 0; i < 4; i++) await client.next();
    client.ws.send(JSON.stringify({ type: "set_camera", payload: { on: true } }));
    expect(await client.next()).toMatchObject({
      type: "players_updated",
      payload: { players: [{ nickname: "Vik", cameraOn: true }] },
    });
    client.ws.send(JSON.stringify({ type: "set_camera", payload: { on: "yes" } }));
    expect(await client.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_MESSAGE" },
    });
    client.ws.close();
  });

  test("refuse un réglage vocal inconnu", async () => {
    const client = await openClient(roomManager.create("Vic").token);
    for (let i = 0; i < 4; i++) await client.next();
    const change = { type: "update_settings", payload: { voiceChatMode: "loud" } };
    client.ws.send(JSON.stringify(change));
    expect(await client.next()).toMatchObject({
      type: "error",
      payload: { code: "INVALID_MESSAGE" },
    });
    client.ws.close();
  });
});
