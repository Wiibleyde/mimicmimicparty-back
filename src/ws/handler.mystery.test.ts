import { describe, expect, test } from "bun:test";
import { initialState } from "../game/core/machine";
import { gameModes } from "../game/modes/game-modes";
import { roomManager } from "../modules/rooms/manager";
import { openClient, play, score, useWsServer } from "./handler-fixtures";
import type { PhaseRound, ServerMessage } from "./protocol";

const SECRET = "secret-sound";
const NAMES = new Map([
  [SECRET, "Chèvre"],
  ["decoy-1", "Tracteur"],
  ["decoy-2", "Moustique"],
]);

async function guessingRoom() {
  const host = roomManager.create("Zoé");
  const guests = ["Yann", "Xavier"].map((name) => {
    const guest = roomManager.join(host.room.code, name);
    if (!guest.ok) throw new Error(guest.code);
    return guest;
  });
  const [imitatorId, ...guesserIds] = [host.playerId, ...guests.map((g) => g.playerId)];
  const ids = [host.playerId, ...guesserIds];
  host.room.soundNames = NAMES;
  host.room.game = play(initialState(gameModes.mystery ?? gameModes.classic), [
    {
      type: "start",
      playerIds: ids,
      soundIds: [SECRET, "other"],
      rounds: 3,
      mystery: { order: ids, choices: [["decoy-1", SECRET, "decoy-2"]] },
    },
    "tick",
    { type: "ready", playerId: imitatorId as string },
    "tick",
    {
      type: "submit",
      playerId: imitatorId as string,
      durationMs: 500,
      score: score(80),
      hasAudio: true,
    },
  ]);
  const tokens = [host.token, ...guests.map((g) => g.token)];
  const clients = await Promise.all(tokens.map(async (token) => collect(await openClient(token))));
  return { room: host.room, ids, clients };
}

function collect(client: Awaited<ReturnType<typeof openClient>>) {
  const received: ServerMessage[] = [];
  const pump = async () => {
    for (;;) received.push(await client.next());
  };
  void pump();
  return { ws: client.ws, received };
}

const rounds = (messages: ServerMessage[]): PhaseRound[] =>
  messages.flatMap((m) => (m.type === "phase_changed" && m.payload.round ? [m.payload.round] : []));

describe("serveur WebSocket : Son mystère", () => {
  useWsServer();

  test("ne donne le son qu'à l'imitateur et les choix qu'aux devineurs", async () => {
    const { room, ids, clients } = await guessingRoom();
    const [imitator, firstGuesser, secondGuesser] = clients;
    await Bun.sleep(30);

    for (const guesser of [firstGuesser, secondGuesser]) {
      const text = JSON.stringify(guesser?.received);
      expect(text).not.toContain(SECRET);
      expect(rounds(guesser?.received ?? []).at(-1)).toMatchObject({
        soundId: null,
        soundUrl: null,
        mystery: { imitatorId: ids[0], choices: ["Tracteur", "Chèvre", "Moustique"], answer: null },
      });
    }
    const imitatorText = JSON.stringify(imitator?.received);
    for (const name of NAMES.values()) expect(imitatorText).not.toContain(name);
    expect(rounds(imitator?.received ?? []).at(-1)).toMatchObject({
      soundId: SECRET,
      mystery: { choices: null },
    });

    firstGuesser?.ws.send(
      JSON.stringify({ type: "guess", payload: { roundId: room.game.round?.id, choice: 1 } }),
    );
    await Bun.sleep(30);
    expect(rounds(firstGuesser?.received ?? []).at(-1)?.mystery).toMatchObject({
      guessedIds: [ids[1]],
      ownChoice: 1,
    });
    expect(rounds(secondGuesser?.received ?? []).at(-1)?.mystery).toMatchObject({
      guessedIds: [ids[1]],
      ownChoice: null,
    });

    secondGuesser?.ws.send(
      JSON.stringify({ type: "guess", payload: { roundId: room.game.round?.id, choice: 0 } }),
    );
    await Bun.sleep(30);
    for (const client of clients) {
      expect(rounds(client.received).at(-1)).toMatchObject({
        soundId: SECRET,
        mystery: {
          choices: ["Tracteur", "Chèvre", "Moustique"],
          answer: 1,
          guesses: { [ids[1] as string]: 1, [ids[2] as string]: 0 },
          points: {
            [ids[0] as string]: 50,
            [ids[1] as string]: expect.any(Number),
            [ids[2] as string]: 0,
          },
        },
      });
    }
    for (const client of clients) client.ws.close();
  });

  test("refuse la réponse de l'imitateur", async () => {
    const { room, clients } = await guessingRoom();
    const [imitator] = clients;
    imitator?.ws.send(
      JSON.stringify({ type: "guess", payload: { roundId: room.game.round?.id, choice: 1 } }),
    );
    await Bun.sleep(30);
    expect(imitator?.received.at(-1)).toMatchObject({
      type: "error",
      payload: { code: "INVALID_GUESS" },
    });
    for (const client of clients) client.ws.close();
  });
});
