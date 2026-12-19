import { expect, test } from "bun:test";
import { gameModes } from "../../game/modes/game-modes";
import { waitFor } from "../../testing/wait-for";
import { requestToken, settle, voiceSetup } from "./voice-fixtures";

test.each(Object.values(gameModes).map(({ id }) => id))(
  "%s : LiveKit retire le droit de parler au lancement et le rend aux résultats",
  async (mode) => {
    const ctx = voiceSetup();
    const { rooms, room, host, guest, voice, webhook } = ctx;
    const third = rooms.join(room.code, "Chloé");
    if (!third.ok) throw new Error(third.code);
    const playerIds = [host.playerId, guest.playerId, third.playerId];
    for (const id of playerIds) {
      await webhook("participant_joined", id);
      rooms.setLobbyReady(room.code, id, true);
    }
    rooms.updateSettings(room.code, host.playerId, { mode });
    await settle();
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([true, true, true]);

    const spoken: string[] = [];
    const applyRights = voice.server.setCanPublish;
    voice.server.setCanPublish = async (code, identity, canPublish) => {
      if (canPublish) spoken.push(room.game.phase);
      await applyRights(code, identity, canPublish);
    };
    const started = await rooms.start(room.code, host.playerId);
    expect(started.ok).toBe(true);
    await settle();
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([false, false, false]);

    await waitFor(() => room.game.phase === "results");
    await settle();
    expect(new Set(spoken)).toEqual(new Set(["results"]));
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([true, true, true]);
  },
);

test("un joueur qui se connecte au vocal pendant une manche ne peut pas parler", async () => {
  const { rooms, room, host, guest, voice, webhook } = voiceSetup();
  rooms.setLobbyReady(room.code, guest.playerId, true);
  await rooms.start(room.code, host.playerId);
  await webhook("participant_joined", guest.playerId);
  await settle();
  expect(voice.rights.get(guest.playerId)).toBe(false);
});

test("l'hôte désactive le vocal : participants retirés et plus de jeton", async () => {
  const ctx = voiceSetup();
  const { rooms, room, host, guest, voice, webhook } = ctx;
  await webhook("participant_joined", guest.playerId);
  expect(rooms.updateSettings(room.code, guest.playerId, { voiceChatMode: "off" })).toEqual({
    ok: false,
    code: "NOT_HOST",
  });
  rooms.updateSettings(room.code, host.playerId, { voiceChatMode: "off" });
  await settle();
  expect(voice.removed).toEqual([guest.playerId]);
  expect((await requestToken(ctx, guest.sessionToken)).status).toBe(409);
});
