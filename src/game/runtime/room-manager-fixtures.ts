import { waitFor } from "../../testing/wait-for";
import type { GameMode } from "../core/types";
import { classicMode } from "../modes/classic";
import { gameModes } from "../modes/game-modes";
import { MIN_ONSET_GAP_MS, type SoundFeatures } from "../scoring/features";
import type { Room, SoundCatalog } from "./room";
import { createRoomManager } from "./room-manager";

export const reference: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 10,
  durationMs: 1_000,
  pitch: Array.from({ length: 100 }, (_, i) => 60 + Math.floor(i / 20)),
  onsets: [0, 200, 400, 600, 800],
};
export const take: SoundFeatures = { ...reference, onsets: [0, 300] };

export const catalog: SoundCatalog = {
  soundPool: async () => ({ ok: true, soundIds: ["sound-a", "sound-b", "sound-c"] }),
  referenceFeatures: async (ids) => new Map(ids.map((id) => [id, reference])),
  soundNames: async (ids) => new Map(ids.map((id) => [id, `Nom de ${id}`])),
};

export type TestOptions = Parameters<typeof createRoomManager>[1] & {
  soundCatalog?: SoundCatalog;
  mode?: GameMode;
  telephone?: GameMode;
};

const instantWheel: GameMode = {
  ...classicMode,
  durations: { ...classicMode.durations, wheelMs: 0 },
};

export function testRoomManager({
  soundCatalog = catalog,
  mode = instantWheel,
  telephone = gameModes.telephone,
  ...options
}: TestOptions = {}) {
  return createRoomManager(soundCatalog, {
    random: () => 0,
    modes: { ...gameModes, classic: mode, telephone },
    ...options,
  });
}

export async function startGame(
  rooms: ReturnType<typeof testRoomManager>,
  room: Room,
  playerId: string,
) {
  await rooms.start(room.code, playerId);
  await waitFor(() => room.game.phase === "loading");
}

export function worstCase(durationMs: number, hopMs: number, shift: number): SoundFeatures {
  return {
    version: 1,
    sampleRate: 16_000,
    hopMs,
    durationMs,
    pitch: Array.from({ length: durationMs / hopMs + 1 }, (_, i) => 50 + ((i * 7 + shift) % 40)),
    onsets: Array.from({ length: durationMs / MIN_ONSET_GAP_MS }, (_, i) => i * 50 + shift),
  };
}

export const quickMode: GameMode = {
  id: "classic",
  rounds: 1,
  minPlayers: 1,
  uniqueSounds: false,
  durations: {
    wheelMs: 5,
    listeningMs: 5,
    countdownMs: 0,
    imitatingMs: 5,
    submitGraceMs: 0,
    revealPaddingMs: 5,
    takeListeningPaddingMs: 5,
    resultsMs: 5,
    funnyVoteMs: 5,
  },
};

export async function playingRoom(mode = quickMode, autoReady = true) {
  const rooms = testRoomManager({ mode, loadingTimeoutMs: 5, startDelayMs: 0 });
  const phases: string[] = [];
  const { room, playerId } = rooms.create("Alice");
  rooms.onPhaseChange(({ game }) => {
    phases.push(game.phase);
    const roundId = game.round?.id ?? "";
    if (autoReady && game.phase === "loading")
      queueMicrotask(() => rooms.ready(room.code, playerId, roundId));
  });
  await rooms.start(room.code, playerId);
  return { rooms, room, phases, aliceId: playerId };
}

export async function revealingRoom(
  random: () => number,
  durations: Partial<GameMode["durations"]> = {},
  features = take,
  extraPlayers = 0,
) {
  const rooms = testRoomManager({
    mode: {
      ...quickMode,
      durations: {
        ...quickMode.durations,
        imitatingMs: 60_000,
        revealPaddingMs: 60_000,
        ...durations,
      },
    },
    loadingTimeoutMs: 5,
    startDelayMs: 0,
    random,
  });
  const { room, playerId: aliceId } = rooms.create("Alice");
  const bob = rooms.join(room.code, "Bob");
  if (!bob.ok) throw new Error(bob.code);
  rooms.setLobbyReady(room.code, bob.playerId, true);
  const extraIds = Array.from({ length: extraPlayers }, (_, i) => {
    const extra = rooms.join(room.code, `Extra${i}`);
    if (!extra.ok) throw new Error(extra.code);
    rooms.setLobbyReady(room.code, extra.playerId, true);
    return extra.playerId;
  });
  const ids = [aliceId, bob.playerId, ...extraIds];
  await startGame(rooms, room, aliceId);
  const roundId = room.game.round?.id ?? "";
  for (const id of ids) rooms.ready(room.code, id, roundId);
  await waitFor(() => room.game.phase === "imitating");
  for (const id of ids) rooms.submit(room.code, id, roundId, features);
  return { rooms, room, aliceId, bobId: bob.playerId, extraIds };
}
