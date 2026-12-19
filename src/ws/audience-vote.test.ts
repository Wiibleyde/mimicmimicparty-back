import { describe, expect, test } from "bun:test";
import { limits } from "../lib/limits";
import { roomManager } from "../modules/rooms/manager";
import { waitFor } from "../testing/wait-for";
import { publicVoteRoom, watch } from "./audience-fixtures";
import { openClient, play, revealingGame, useWsServer } from "./handler-fixtures";

function votingRoom() {
  const created = publicVoteRoom();
  const { room, hostId, guestIds } = created;
  room.game = play(revealingGame(room.game, [hostId, ...guestIds], [80, 60]), ["tick", "tick"]);
  const { round, phase } = room.game;
  if (!round) throw new Error("no round");
  expect(phase).toBe("voting");
  return { ...created, roundId: round.id, bobId: guestIds[0] ?? "" };
}

describe("vote du public par WebSocket", () => {
  useWsServer();

  test("l'hôte ouvre, le public vote et change d'avis, le gagnant est désigné à la clôture", async () => {
    const { room, token, hostId, bobId, roundId } = votingRoom();
    const host = await openClient(token);
    const [first, second] = await Promise.all([watch(room.code).open(), watch(room.code).open()]);
    const vote = (targetPlayerId: string) => ({
      type: "vote",
      payload: { roundId, targetPlayerId },
    });
    await first.waitForType("phase_changed");
    first.send(vote(bobId));
    expect((await first.waitForType("error")).payload.code).toBe("INVALID_PHASE");

    host.ws.send(JSON.stringify({ type: "open_vote", payload: { roundId, duration: 60_000 } }));
    const opened = await first.waitForType("phase_changed", 2);
    expect(opened.payload).toMatchObject({
      phase: "voting",
      deadline: expect.any(Number),
      round: { vote: { status: "open", counts: { [hostId]: 0, [bobId]: 0 }, winnerIds: [] } },
    });

    first.send(vote(hostId));
    second.send(vote(bobId));
    await second.waitForType("vote_recorded");
    first.send(vote(bobId));
    expect((await first.waitForType("vote_recorded", 2)).payload).toEqual({
      roundId,
      targetPlayerId: bobId,
    });
    expect(second.all("vote_recorded")).toHaveLength(1);
    await waitFor(() => second.all("vote_update").at(-1)?.payload.counts[bobId] === 2);

    first.send(vote("inconnu"));
    expect((await first.waitForType("error", 2)).payload.code).toBe("INVALID_VOTE");

    host.ws.send(JSON.stringify({ type: "close_vote" }));
    await waitFor(() => second.all("phase_changed").at(-1)?.payload.phase === "results");
    expect(second.all("phase_changed").at(-1)?.payload.round?.vote).toMatchObject({
      status: "closed",
      counts: { [hostId]: 0, [bobId]: 2 },
      winnerIds: [bobId],
    });
    for (const { ws } of [host, first, second]) ws.close();
  });

  test("en fin de partie, le public reçoit les titres mais pas les prises conservées", async () => {
    const { room } = votingRoom();
    room.game = { ...room.game, phase: "finished" };
    const spectator = await watch(room.code).open();
    await spectator.waitForType("titles");
    spectator.send({ type: "ping", payload: { ts: 1 } });
    await spectator.waitForType("pong");
    expect(spectator.all("replay_takes")).toHaveLength(0);
    spectator.ws.close();
  });

  test("une session qui se reconnecte retrouve son vote et ne vote pas deux fois", async () => {
    const { room, hostId, bobId, roundId } = votingRoom();
    roomManager.openVote(room.code, hostId, roundId, 60_000);
    const { open } = watch(room.code);
    const before = await open();
    before.send({ type: "vote", payload: { roundId, targetPlayerId: bobId } });
    await before.waitForType("vote_recorded");
    before.ws.close();
    await before.closed();

    const after = await open();
    expect((await after.waitForType("vote_recorded")).payload.targetPlayerId).toBe(bobId);
    after.send({ type: "vote", payload: { roundId, targetPlayerId: hostId } });
    await after.waitForType("vote_recorded", 2);
    expect([...(room.game.round?.vote?.ballots.values() ?? [])]).toEqual([hostId]);
    after.ws.close();
  });

  test("regroupe les décomptes diffusés", async () => {
    const { room, hostId, bobId, roundId } = votingRoom();
    roomManager.openVote(room.code, hostId, roundId, 60_000);
    const client = await watch(room.code).open();
    await client.waitForType("phase_changed");
    for (let i = 0; i < 50; i++) roomManager.vote(room.code, `s${i}`, roundId, bobId);
    await Bun.sleep(limits.voteUpdateIntervalMs + 100);
    const updates = client.all("vote_update");
    expect(updates).toHaveLength(2);
    expect(updates.at(-1)?.payload.counts[bobId]).toBe(50);
    client.ws.close();
  });

  test("un joueur ne peut pas voter", async () => {
    const { token, bobId, room, hostId, roundId } = votingRoom();
    roomManager.openVote(room.code, hostId, roundId, 60_000);
    const host = await openClient(token);
    host.ws.send(JSON.stringify({ type: "vote", payload: { roundId, targetPlayerId: bobId } }));
    let message = await host.next();
    while (message.type !== "error") message = await host.next();
    expect(message.payload.code).toBe("INVALID_MESSAGE");
    expect(room.game.round?.vote?.ballots.size).toBe(0);
    host.ws.close();
  });
});
