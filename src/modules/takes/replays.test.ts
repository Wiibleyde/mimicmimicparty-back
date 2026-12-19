import { describe, expect, test } from "bun:test";
import { type Ctx, imitating, type Options, submitAll, takePath, upload } from "./routes-fixtures";

async function afterRound(
  scores: number[],
  options: Options = {},
  before?: (ctx: Ctx) => void,
  consent = true,
) {
  const ctx = await imitating({ guestNames: ["Bob", "Carol"], ...options });
  const players = [ctx.host, ...ctx.guests];
  for (const { sessionToken } of players) await upload(ctx, { token: sessionToken });
  submitAll(ctx);
  const { round } = ctx.room.game;
  if (!round) throw new Error("Aucun round");
  const scored = players.map(({ playerId }, i) => [
    playerId,
    { total: scores[i] ?? 0, pitch: scores[i] ?? 0, rhythm: null },
  ]);
  ctx.room.game = { ...ctx.room.game, round: { ...round, scores: Object.fromEntries(scored) } };
  if (consent) {
    for (const { playerId } of players)
      ctx.service.replays.setKeepTakes(ctx.room.code, playerId, true);
  }
  before?.(ctx);
  next(ctx, "results");
  return { ...ctx, ids: players.map(({ playerId }) => playerId) };
}

function next({ rooms, room, host }: Ctx, phase: string) {
  while (room.game.phase !== phase) {
    if (!rooms.next(room.code, host.playerId).ok) throw new Error(room.game.phase);
  }
}

const keptIds = ({ service, room }: Ctx) =>
  service.replays.list(room.code).map(({ playerId }) => playerId);

describe("prises conservées pour le replay", () => {
  test("garde les meilleures prises du round et les sert jusqu'au retour au lobby", async () => {
    const ctx = await afterRound([40, 90, 70]);
    const [alice = "", bob = "", carol = ""] = ctx.ids;
    expect(ctx.service.replays.list(ctx.room.code)).toEqual(
      [
        { playerId: bob, score: 90 },
        { playerId: carol, score: 70 },
      ].map((take) => ({
        ...take,
        roundId: ctx.roundId,
        roundIndex: 0,
        soundId: "sound-a",
        soundUrl: "/sounds/sound-a/playback.mp3",
        takeUrl: takePath(ctx, take.playerId),
      })),
    );
    next(ctx, "finished");
    expect((await ctx.router.request(takePath(ctx, bob))).status).toBe(200);
    expect((await ctx.router.request(takePath(ctx, alice))).status).toBe(404);

    ctx.rooms.playAgain(ctx.room.code, ctx.host.playerId);
    expect(keptIds(ctx)).toEqual([]);
    expect((await ctx.router.request(takePath(ctx, bob))).status).toBe(404);
  });

  test("ne garde aucune prise tant qu'aucun joueur n'a donné son accord", async () => {
    const ctx = await afterRound([40, 90, 70], {}, undefined, false);
    expect(keptIds(ctx)).toEqual([]);
    expect((await ctx.router.request(takePath(ctx, ctx.ids[1] ?? ""))).status).toBe(404);
  });

  test("ne garde que les prises des joueurs qui ont accepté", async () => {
    const ctx = await afterRound([40, 90, 70], {}, ({ service, room, host }) => {
      for (const id of [host.playerId]) service.replays.setKeepTakes(room.code, id, false);
    });
    expect(keptIds(ctx)).toEqual([ctx.ids[1] ?? "", ctx.ids[2] ?? ""]);
  });

  test("ne garde pas la prise d'un joueur qui refuse, la suivante prend sa place", async () => {
    const ctx = await afterRound([40, 90, 70], {}, ({ service, room, guest }) =>
      service.replays.setKeepTakes(room.code, guest.playerId, false),
    );
    expect(keptIds(ctx)).toEqual([ctx.ids[2] ?? "", ctx.ids[0] ?? ""]);
  });

  test("supprime à la demande les prises déjà gardées, et celles d'un joueur parti", async () => {
    const ctx = await afterRound([40, 90, 70]);
    const [, bob = "", carol = ""] = ctx.ids;
    ctx.service.replays.setKeepTakes(ctx.room.code, bob, false);
    expect(keptIds(ctx)).toEqual([carol]);
    expect((await ctx.router.request(takePath(ctx, bob))).status).toBe(404);
    ctx.service.replays.setKeepTakes(ctx.room.code, bob, true);
    expect(keptIds(ctx)).toEqual([carol]);
    ctx.rooms.leave(ctx.room.code, carol);
    expect(keptIds(ctx)).toEqual([]);
  });

  test("oublie tout à la fermeture de la salle", async () => {
    const ctx = await afterRound([40, 90, 70]);
    for (const id of ctx.ids) ctx.rooms.leave(ctx.room.code, id);
    expect(keptIds(ctx)).toEqual([]);
  });
});

describe("replay synchronisé", () => {
  test("seul l'hôte le pilote, en fin de partie, sur une prise conservée", async () => {
    const ctx = await afterRound([40, 90, 70]);
    const [alice = "", bob = ""] = ctx.ids;
    const { code } = ctx.room;
    const { control } = ctx.service.replays;
    const play = { roundId: ctx.roundId, playerId: bob, positionMs: 500, playing: true };
    expect(control(code, alice, play)).toEqual({ ok: false, reason: "NOT_FINISHED" });
    next(ctx, "finished");
    expect(control(code, bob, play)).toEqual({ ok: false, reason: "NOT_HOST" });
    expect(control(code, alice, { ...play, playerId: alice })).toEqual({
      ok: false,
      reason: "UNKNOWN_TAKE",
    });

    const before = Date.now();
    const started = control(code, alice, play);
    if (!started.ok) throw new Error(started.reason);
    expect(started.state).toMatchObject({ playerId: bob, positionMs: 500 });
    expect(started.state.startAt).toBeGreaterThan(before);
    expect(control(code, alice, { ...play, playing: false })).toMatchObject({
      ok: true,
      state: { startAt: null },
    });
  });
});
