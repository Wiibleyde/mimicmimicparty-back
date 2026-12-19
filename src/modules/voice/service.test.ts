import { describe, expect, test } from "bun:test";
import { requestToken, settle, voiceSetup } from "./voice-fixtures";

async function refusal(res: Response) {
  const { error } = (await res.json()) as { error: { code: string } };
  return [res.status, error.code];
}

describe("POST /voice/token", () => {
  test("donne à un joueur un jeton pour sa salle et son identité", async () => {
    const ctx = voiceSetup();
    const res = await requestToken(ctx, ctx.guest.sessionToken);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      url: "ws://voice.test",
      token: `${ctx.room.code}:${ctx.guest.playerId}`,
    });
  });

  test("refuse un spectateur, un overlay, un joueur d'une autre salle et un joueur parti", async () => {
    const ctx = voiceSetup();
    const { rooms, room, host, guest } = ctx;
    rooms.updateSettings(room.code, host.playerId, { mode: "public_vote" });
    const spectator = rooms.watch(room.code, "Zoé");
    if (!spectator.ok) throw new Error(spectator.code);
    const stranger = rooms.create("Mallory");
    rooms.leave(room.code, guest.playerId);

    for (const token of [
      "",
      spectator.sessionToken,
      room.overlay.token,
      stranger.sessionToken,
      guest.sessionToken,
    ]) {
      expect(await refusal(await requestToken(ctx, token))).toEqual([401, "INVALID_SESSION"]);
    }
  });

  test("refuse un compte rendu muet", async () => {
    const ctx = voiceSetup({ isMuted: async () => true });
    const res = await requestToken(ctx, ctx.host.sessionToken);
    expect(await refusal(res)).toEqual([403, "ACCOUNT_MUTED"]);
  });

  test("sans configuration ou LiveKit en panne : 503", async () => {
    const absent = voiceSetup({ configured: false });
    expect(absent.service.available).toBe(false);
    const res = await requestToken(absent, absent.host.sessionToken);
    expect(await refusal(res)).toEqual([503, "VOICE_UNAVAILABLE"]);

    const down = voiceSetup();
    down.voice.server.openRoom = async () => {
      throw new Error("down");
    };
    const failed = await requestToken(down, down.host.sessionToken);
    expect(await refusal(failed)).toEqual([503, "VOICE_UNAVAILABLE"]);
  });
});

describe("participants", () => {
  test("un joueur reçoit le droit de parler une fois connecté", async () => {
    const { voice, host, webhook } = voiceSetup();
    await webhook("participant_joined", host.playerId);
    await settle();
    expect(voice.rights.get(host.playerId)).toEqual(["microphone"]);
  });

  test("refuse un webhook non signé", async () => {
    const { router } = voiceSetup();
    const res = await router.request("/voice/webhook", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });

  test("un joueur qui quitte la salle est retiré du vocal, même s'il revient avec son jeton", async () => {
    const { rooms, room, voice, guest, webhook } = voiceSetup();
    await webhook("participant_joined", guest.playerId);
    rooms.leave(room.code, guest.playerId);
    await settle();
    expect(voice.removed).toEqual([guest.playerId]);

    await webhook("participant_left", guest.playerId);
    await webhook("participant_joined", guest.playerId, "PA_again");
    await settle();
    expect(voice.removed).toEqual([guest.playerId, guest.playerId]);
    expect(voice.rights.size).toBe(0);
  });

  test("le départ d'une ancienne connexion ne fait pas oublier la nouvelle", async () => {
    const { rooms, room, voice, guest, webhook } = voiceSetup();
    await webhook("participant_joined", guest.playerId, "PA_old");
    await webhook("participant_joined", guest.playerId, "PA_new");
    await webhook("participant_left", guest.playerId, "PA_old");
    rooms.leave(room.code, guest.playerId);
    await settle();
    expect(voice.removed).toEqual([guest.playerId]);
  });

  test("ferme le salon vocal avec la salle", async () => {
    const { rooms, room, voice, host, guest, webhook } = voiceSetup();
    await webhook("participant_joined", host.playerId);
    rooms.leave(room.code, host.playerId);
    rooms.leave(room.code, guest.playerId);
    expect(voice.closed).toEqual([room.code]);
  });

  test("une sanction MUTE coupe le joueur en cours de partie", async () => {
    const muted = new Set<string>();
    const { voice, host, sanctions, webhook } = voiceSetup({
      isMuted: async (userId) => muted.has(userId),
    });
    await webhook("participant_joined", host.playerId);
    await settle();
    muted.add("u-alice");
    sanctions.sanctioned({
      id: "s1",
      userId: "u-alice",
      authorId: null,
      type: "MUTE",
      reason: "",
      expiresAt: null,
      createdAt: new Date(),
    });
    await settle();
    expect(voice.rights.get(host.playerId)).toEqual([]);
  });
});
