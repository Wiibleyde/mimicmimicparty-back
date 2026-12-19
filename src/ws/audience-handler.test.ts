import { describe, expect, spyOn, test } from "bun:test";
import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { soundService } from "../modules/sounds/service";
import { waitFor } from "../testing/wait-for";
import { openAudience, publicVoteRoom, watch } from "./audience-fixtures";
import { catalog, openClient, useWsServer } from "./handler-fixtures";

describe("WebSocket du public", () => {
  useWsServer();

  test("un spectateur reçoit l'état de la salle, sans les ids de compte", async () => {
    const { room } = publicVoteRoom();
    for (const player of room.players) player.userId = "account-id";
    const { spectator, open } = watch(room.code);
    const client = await open();

    expect((await client.waitForType("welcome")).payload.clientId).toBe(spectator.id);
    const { players } = (await client.waitForType("players_updated")).payload;
    expect(players.map(({ nickname, userId }) => [nickname, userId])).toEqual([
      ["Alice", null],
      ["Bob", null],
    ]);
    expect((await client.waitForType("phase_changed")).payload.phase).toBe("lobby");
    expect((await client.waitForType("spectators_updated")).payload).toEqual({ count: 1 });
    client.ws.close();
  });

  test("un spectateur n'envoie aucune commande de joueur et ne compte pas parmi les joueurs", async () => {
    const { room, hostId } = publicVoteRoom([]);
    const client = await watch(room.code).open();
    await client.waitForType("phase_changed");
    const commands = [
      { type: "start_game" },
      { type: "next" },
      { type: "play_again" },
      { type: "lobby_ready", payload: { ready: true } },
      { type: "update_settings", payload: { mode: "classic" } },
      { type: "ready", payload: { roundId: "r" } },
      { type: "favorite", payload: { roundId: "r", playerId: hostId } },
    ];
    for (const command of commands) client.send(command);
    await client.waitForType("error", commands.length);

    expect(client.all("error").every((m) => m.payload.code === "INVALID_MESSAGE")).toBe(true);
    expect(room.settings.mode).toBe("public_vote");
    expect(room.players).toHaveLength(1);
    expect(await roomManager.start(room.code, hostId)).toEqual({
      ok: false,
      code: "NOT_ENOUGH_PLAYERS",
      minPlayers: 2,
    });
    client.ws.close();
  });

  test("un jeton de spectateur n'ouvre pas de session de joueur, et inversement", async () => {
    const { room } = publicVoteRoom();
    const { sessionToken } = watch(room.code);
    expect(roomManager.rejoin(room.code, sessionToken)).toBeUndefined();
    expect(roomManager.authenticate(room.code, sessionToken)).toBeUndefined();

    const player = roomManager.join(room.code, "Chloé");
    if (!player.ok) throw new Error(player.code);
    const refused = await openAudience({
      type: "rejoin",
      payload: { code: room.code, sessionToken: player.sessionToken },
    });
    expect((await refused.waitForType("error")).payload.code).toBe("INVALID_SESSION");
    expect(await refused.closed()).toBe(1008);
  });

  test("le compteur suit les connexions, et une session rouverte remplace l'ancienne", async () => {
    const { room, token } = publicVoteRoom();
    const host = await openClient(token);
    const counts: number[] = [];
    host.ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === "spectators_updated") counts.push(message.payload.count);
    };
    const { open } = watch(room.code);
    const first = await open();
    await waitFor(() => counts.at(-1) === 1);
    const second = await open();
    expect(await first.closed()).toBe(1000);
    second.ws.close();
    await waitFor(() => counts.at(-1) === 0);
    expect(counts.slice(-2)).toEqual([1, 0]);
    host.ws.close();
  });

  test("ferme les connexions du public avec la salle et au-delà du quota de messages", async () => {
    const { room, hostId, guestIds } = publicVoteRoom();
    const noisy = await watch(room.code).open();
    for (let i = 0; i <= limits.audienceMessages.max; i++) {
      noisy.send({ type: "ping", payload: { ts: i } });
    }
    expect(await noisy.closed()).toBe(1008);

    const client = await watch(room.code).open();
    await client.waitForType("phase_changed");
    for (const id of [hostId, ...guestIds]) roomManager.leave(room.code, id);
    expect((await client.waitForType("error")).payload.code).toBe("INVALID_SESSION");
    expect(await client.closed()).toBe(1008);
  });

  test("le public ne reçoit plus les phases si l'hôte choisit un autre mode", async () => {
    const { room, hostId } = publicVoteRoom();
    const client = await watch(room.code).open();
    await client.waitForType("phase_changed");
    roomManager.updateSettings(room.code, hostId, { mode: "classic" });
    expect((await client.waitForType("settings_updated", 2)).payload.mode).toBe("classic");
    await roomManager.start(room.code, hostId);
    expect(room.game.phase).toBe("loading");
    await Bun.sleep(20);
    expect(client.all("phase_changed")).toHaveLength(1);
    client.ws.close();
  });

  test("en Son mystère, ni spectateur ni overlay ne reçoivent le son secret", async () => {
    const { room, hostId } = publicVoteRoom(["Bob", "Chloé"]);
    const access = roomManager.overlayToken(room.code, hostId);
    if (!access.ok) throw new Error(access.code);
    const spectator = watch(room.code);
    const overlay = { type: "overlay", payload: { code: room.code, token: access.token } };
    const before = [await spectator.open(), await openAudience(overlay)];
    for (const client of before) await client.waitForType("phase_changed");

    roomManager.updateSettings(room.code, hostId, { mode: "mystery" });
    catalog.mockResolvedValueOnce(
      ["s-a", "s-b", "s-c", "s-d", "s-e", "s-f"].map((id) => `sound-${id}`),
    );
    const names = spyOn(soundService, "soundNames").mockResolvedValueOnce(new Map());
    expect(await roomManager.start(room.code, hostId)).toMatchObject({ ok: true });
    names.mockRestore();
    const after = [await spectator.open(), await openAudience(overlay)];
    for (const client of after) await client.waitForType("spectators_updated");
    await Bun.sleep(20);

    const secret = room.game.round?.soundId ?? "";
    expect(secret).not.toBe("");
    for (const client of before) expect(client.all("phase_changed")).toHaveLength(1);
    for (const client of after) expect(client.all("phase_changed")).toHaveLength(0);
    for (const client of [...before, ...after]) {
      expect(JSON.stringify(client.messages)).not.toContain(secret);
      client.ws.close();
    }
  });
});
