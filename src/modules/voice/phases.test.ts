import { expect, test } from "bun:test";
import type { GameModeId } from "../../game/core/types";
import type { VoiceSource } from "../../game/core/voice-policy";
import { gameModes } from "../../game/modes/game-modes";
import { reference } from "../../game/runtime/room-manager-fixtures";
import { waitFor } from "../../testing/wait-for";
import { requestToken, settle, voiceSetup } from "./voice-fixtures";

const MIC: VoiceSource[] = ["microphone"];
const CAMERA_PHASES: Record<GameModeId, string[]> = {
  classic: ["reveal"],
  public_vote: ["reveal"],
  telephone: ["imitating", "reveal"],
  mystery: [],
};

test.each(Object.values(gameModes).map(({ id }) => id))(
  "%s : le micro revient aux résultats, la caméra ne va qu'au joueur dont c'est le tour",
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
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([MIC, MIC, MIC]);

    const granted: { phase: string; identity: string; sources: string[]; turn: string | null }[] =
      [];
    const applyRights = voice.server.setPublishSources;
    voice.server.setPublishSources = async (code, identity, sources) => {
      const { phase, round } = room.game;
      const chain = round?.chain;
      const turn =
        phase === "reveal"
          ? (round?.revealOrder[round.revealIndex] ?? null)
          : (chain?.order[chain.activeIndex] ?? null);
      granted.push({ phase, identity, sources, turn });
      await applyRights(code, identity, sources);
    };
    rooms.onPhaseChange(({ code, game: { phase, round } }) => {
      const roundId = round?.id;
      if (!roundId) return;
      setTimeout(() => {
        if (phase === "voting") rooms.next(code, host.playerId);
        for (const id of playerIds) {
          if (phase === "loading") rooms.ready(code, id, roundId);
          if (phase !== "imitating") continue;
          rooms.recordTakeAudio(code, roundId, id);
          rooms.submit(code, id, roundId, reference);
        }
      });
    });
    const started = await rooms.start(room.code, host.playerId);
    expect(started.ok).toBe(true);
    await settle();
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([[], [], []]);

    await waitFor(() => room.game.phase === "results");
    await settle();

    expect(granted.map((g) => g.phase)).toEqual(
      expect.arrayContaining([
        "listening",
        "imitating",
        mode === "mystery" ? "guessing" : "reveal",
      ]),
    );
    const phasesWith = (source: string) => [
      ...new Set(granted.filter((g) => g.sources.includes(source)).map((g) => g.phase)),
    ];
    expect(phasesWith("microphone")).toEqual(["results"]);
    expect(phasesWith("camera")).toEqual(CAMERA_PHASES[mode]);
    expect(granted.every((g) => !g.sources.includes("camera") || g.identity === g.turn)).toBe(true);
    expect(playerIds.map((id) => voice.rights.get(id))).toEqual([MIC, MIC, MIC]);
  },
);

test("un joueur qui se connecte au vocal pendant une manche ne peut pas parler", async () => {
  const { rooms, room, host, guest, voice, webhook } = voiceSetup();
  rooms.setLobbyReady(room.code, guest.playerId, true);
  await rooms.start(room.code, host.playerId);
  await webhook("participant_joined", guest.playerId);
  await settle();
  expect(voice.rights.get(guest.playerId)).toEqual([]);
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

test("un joueur coupé ou un compte muet n'a pas la caméra à son tour, le réglage off retire tout le monde", async () => {
  const muted = new Set<string>();
  const { rooms, room, host, guest, voice, webhook } = voiceSetup({
    isMuted: async (userId) => muted.has(userId),
  });
  for (const { playerId } of [host, guest]) await webhook("participant_joined", playerId);
  const revealing = async (playerId: string) => {
    room.game = {
      ...room.game,
      phase: "reveal",
      round: { revealOrder: [playerId], revealIndex: 0 } as never,
    };
    rooms.setVoiceMuted(room.code, guest.playerId, true);
    rooms.setVoiceMuted(room.code, guest.playerId, false);
    await settle();
    return voice.rights.get(playerId);
  };
  expect(await revealing(guest.playerId)).toEqual(["camera"]);
  rooms.setVoiceMuted(room.code, guest.playerId, true);
  await settle();
  expect(voice.rights.get(guest.playerId)).toEqual([]);

  expect(await revealing(host.playerId)).toEqual(["camera"]);
  muted.add("u-alice");
  expect(await revealing(host.playerId)).toEqual([]);

  room.settings.voiceChatMode = "off";
  rooms.setVoiceMuted(room.code, guest.playerId, true);
  await settle();
  expect(new Set(voice.removed)).toEqual(new Set([host.playerId, guest.playerId]));
});
