import { afterAll, beforeAll, spyOn } from "bun:test";
import { transition } from "../game/core/machine";
import type { GameEvent, GameState } from "../game/core/types";
import type { Room } from "../game/runtime/room";
import type { SoundFeatures } from "../game/scoring/features";
import { app } from "../http/app";
import { roomManager } from "../modules/rooms/manager";
import { soundService } from "../modules/sounds/service";
import { websocketHandler } from "./handler";

import type { ServerMessage } from "./protocol";

export const features: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1000,
  pitch: [60, null],
  onsets: [0],
};

export let server: ReturnType<typeof Bun.serve>;
export let catalog: ReturnType<typeof spyOn<typeof soundService, "activeSoundIds">>;
let references: ReturnType<typeof spyOn<typeof soundService, "referenceFeatures">>;

export function useWsServer() {
  beforeAll(() => {
    catalog = spyOn(soundService, "activeSoundIds");
    catalog.mockResolvedValue(["sound-a", "sound-b", "sound-c"]);
    references = spyOn(soundService, "referenceFeatures");
    references.mockImplementation(async (ids) => new Map(ids.map((id) => [id, features])));
    server = Bun.serve({ port: 0, fetch: app.fetch, websocket: websocketHandler });
  });

  afterAll(() => {
    catalog.mockRestore();
    references.mockRestore();
    server.stop(true);
  });
}

export async function openClient(token: string) {
  const client = new WebSocket(`ws://localhost:${server.port}/ws?token=${token}`);
  const messages: ServerMessage[] = [];
  const pending: ((message: ServerMessage) => void)[] = [];
  client.onmessage = (event) => {
    const message = JSON.parse(event.data) as ServerMessage;
    const resolve = pending.shift();
    if (resolve) resolve(message);
    else messages.push(message);
  };
  await new Promise((resolve) => client.addEventListener("open", resolve, { once: true }));
  const nextMessage = (): Promise<ServerMessage> => {
    const message = messages.shift();
    if (message) return Promise.resolve(message);
    return new Promise((resolve) => pending.push(resolve));
  };
  return { ws: client, next: nextMessage };
}

export async function openClientInRoom(token: string) {
  const client = await openClient(token);
  await client.next();
  await client.next();
  await client.next();
  return client;
}

export async function closeCodeAfter(send: (client: WebSocket) => void) {
  const { ws: client } = await openClient(roomManager.create("Mallory").token);
  const closed = new Promise<number>((resolve) =>
    client.addEventListener("close", (event) => resolve(event.code), { once: true }),
  );
  send(client);
  return closed;
}

export const score = (total: number) => ({ total, pitch: total, rhythm: null });

export function play(game: GameState, steps: (GameEvent | "tick")[]): GameState {
  const ctx = {
    now: Date.now(),
    newId: () => crypto.randomUUID(),
    loadingTimeoutMs: 60_000,
    startDelayMs: 0,
    random: () => 0,
  };
  const tick = (state: GameState): GameEvent => ({
    type: "timeout",
    phase: state.phase,
    stepId: state.round?.stepId ?? "",
  });
  return steps.reduce(
    (state, step) => transition(state, step === "tick" ? tick(state) : step, ctx).state,
    game,
  );
}

export function instantWheel(room: Room) {
  const { mode } = room.game;
  room.game = { ...room.game, mode: { ...mode, durations: { ...mode.durations, wheelMs: 0 } } };
}

export const imitatingSteps = (ids: string[]): (GameEvent | "tick")[] => [
  { type: "start", playerIds: ids, soundIds: ["sound-a"] },
  "tick",
  ...ids.map((playerId): GameEvent => ({ type: "ready", playerId })),
  "tick",
];

export function revealingGame(game: GameState, ids: string[], totals: number[]): GameState {
  return play(game, [
    ...imitatingSteps(ids),
    ...ids.map(
      (playerId, i): GameEvent => ({
        type: "submit",
        playerId,
        durationMs: 1_000,
        score: score(totals[i] ?? 0),
      }),
    ),
  ]);
}

export async function rejoinMessages(code: string, sessionToken: string) {
  const back = new WebSocket(`ws://localhost:${server.port}/ws?rejoin`);
  const messages: ServerMessage[] = [];
  back.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data))));
  await new Promise((resolve) => back.addEventListener("open", resolve, { once: true }));
  back.send(JSON.stringify({ type: "rejoin", payload: { code, sessionToken } }));
  await Bun.sleep(20);
  back.close();
  return messages;
}
