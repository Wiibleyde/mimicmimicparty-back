import { expect, test } from "bun:test";
import { sessionCookie } from "../../testing/account-fixtures";
import { settle, type VoiceSetup, voiceSetup } from "./voice-fixtures";

function mute(
  { router, room }: VoiceSetup,
  sessionToken: string,
  targetId: string,
  { muted = true, cookie = {} }: { muted?: boolean; cookie?: Record<string, string> } = {},
) {
  return router.request(`/voice/players/${targetId}/mute`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
      ...cookie,
    },
    body: JSON.stringify({ code: room.code, muted }),
  });
}

test("l'hôte coupe puis rétablit un joueur, et l'action est journalisée", async () => {
  const ctx = voiceSetup();
  const { room, host, guest, voice, audit, webhook } = ctx;
  await webhook("participant_joined", guest.playerId);
  await settle();

  expect((await mute(ctx, host.sessionToken, guest.playerId)).status).toBe(204);
  await settle();
  expect(voice.rights.get(guest.playerId)).toEqual([]);
  expect(room.players.map((p) => p.voiceMuted)).toEqual([false, true]);

  await mute(ctx, host.sessionToken, guest.playerId);
  await mute(ctx, host.sessionToken, guest.playerId, { muted: false });
  await settle();
  expect(voice.rights.get(guest.playerId)).toEqual(["microphone"]);
  expect(audit.entries).toMatchObject([
    { action: "voice.unmute" },
    {
      action: "voice.mute",
      actorId: "u-alice",
      targetType: "player",
      targetId: guest.playerId,
      details: { roomCode: room.code, isHost: true, actorPlayerId: host.playerId },
    },
  ]);
});

test("un joueur ordinaire, un joueur d'une autre salle ou une cible absente sont refusés", async () => {
  const ctx = voiceSetup();
  const { rooms, host, guest, audit } = ctx;
  const stranger = rooms.create("Mallory");
  expect((await mute(ctx, guest.sessionToken, host.playerId)).status).toBe(403);
  expect((await mute(ctx, stranger.sessionToken, guest.playerId)).status).toBe(401);
  expect((await mute(ctx, host.sessionToken, stranger.playerId)).status).toBe(404);
  expect(audit.entries).toEqual([]);
});

test("un modérateur joueur de la salle peut couper l'hôte, pas avec le compte d'un autre", async () => {
  const ctx = voiceSetup();
  const { rooms, room, host, guest, accounts } = ctx;
  const registered = await accounts.service.register({
    email: "modo@example.test",
    password: "password123",
    pseudo: "Modo",
  });
  if (!registered.ok) throw new Error(registered.code);
  accounts.repository.save({ id: registered.account.id, role: "MODERATOR" });
  const cookie = sessionCookie(registered.token);
  const moderator = rooms.join(room.code, "Modo", undefined, {
    userId: registered.account.id,
    avatarUrl: null,
  });
  if (!moderator.ok) throw new Error(moderator.code);

  expect((await mute(ctx, guest.sessionToken, host.playerId, { cookie })).status).toBe(403);
  expect((await mute(ctx, moderator.sessionToken, host.playerId, { cookie })).status).toBe(204);
  expect(room.players[0]?.voiceMuted).toBe(true);
});
