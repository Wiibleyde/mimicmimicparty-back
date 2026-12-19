import type { GameMode } from "../../game/core/types";
import { createRoomManager } from "../../game/runtime/room-manager";
import type { SoundFeatures } from "../../game/scoring/features";
import { waitFor } from "../../testing/wait-for";
import { createTakeRoutes } from "./routes";
import { createTakeService } from "./service";
import type { Transcode } from "./types";

export const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;

const slowReveal: GameMode = {
  id: "classic",
  rounds: 1,
  minPlayers: 1,
  uniqueSounds: false,
  durations: {
    wheelMs: 5,
    listeningMs: 5,
    countdownMs: 0,
    imitatingMs: 60_000,
    submitGraceMs: 0,
    revealPaddingMs: 60_000,
    takeListeningPaddingMs: 5,
    resultsMs: 60_000,
    funnyVoteMs: 60_000,
  },
};
export const quickReveal: GameMode = {
  ...slowReveal,
  durations: { ...slowReveal.durations, revealPaddingMs: 5 },
};

const takeFeatures: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1,
  pitch: [],
  onsets: [],
};

const fakeMp3: Transcode = async () => new Uint8Array([1, 2, 3, 4]).buffer;

export type Options = {
  transcode?: Transcode;
  mode?: GameMode;
  maxTranscodes?: number;
  isMuted?: (userId: string) => Promise<boolean>;
  account?: { userId: string; avatarUrl: null };
  guestNames?: string[];
  chain?: boolean;
};

export async function imitating({
  transcode = fakeMp3,
  mode = slowReveal,
  maxTranscodes,
  isMuted,
  account,
  guestNames = ["Bob"],
  chain = false,
}: Options = {}) {
  const rooms = createRoomManager(
    {
      soundPool: async () => ({ ok: true, soundIds: ["sound-a"] }),
      referenceFeatures: async () => new Map(),
      soundNames: async () => new Map(),
    },
    {
      modes: { classic: mode, telephone: { ...mode, id: "telephone", minPlayers: 3 } },
      loadingTimeoutMs: 5,
      startDelayMs: 0,
      random: () => 0,
    },
  );
  const service = createTakeService({ rooms, transcode, maxTranscodes, isMuted });
  const router = createTakeRoutes(service);
  const host = rooms.create("Alice", undefined, { account });
  const { room } = host;
  const guests = guestNames.map((name) => {
    const guest = rooms.join(room.code, name);
    if (!guest.ok) throw new Error(guest.code);
    rooms.setLobbyReady(room.code, guest.playerId, true);
    return guest;
  });
  const [guest] = guests;
  if (!guest) throw new Error("Aucun invité");
  if (chain) rooms.updateSettings(room.code, host.playerId, { mode: "telephone" });
  await rooms.start(room.code, host.playerId);
  await waitFor(() => room.game.phase === "loading");
  const roundId = room.game.round?.id ?? "";
  for (const { playerId } of [host, ...guests]) rooms.ready(room.code, playerId, roundId);
  await waitFor(() => room.game.phase === "imitating");
  return { rooms, service, router, room, host, guest, guests, roundId };
}

export type Ctx = Awaited<ReturnType<typeof imitating>>;

export type UploadOptions = {
  body?: Uint8Array | ArrayBuffer | ReadableStream;
  type?: string;
  token?: string;
  code?: string;
  round?: string;
};

export function upload(
  { router, room, roundId, host }: Ctx,
  {
    body = new Uint8Array([1, 2, 3]),
    type = "audio/webm;codecs=opus",
    token = host.sessionToken,
    code = room.code,
    round = roundId,
  }: UploadOptions = {},
  target: { request: typeof router.request } = router,
) {
  return target.request(`/rooms/${code}/rounds/${round}/take`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": type },
    body,
  });
}

export const submitTake = ({ rooms, room, roundId }: Ctx, playerId: string) =>
  rooms.submit(room.code, playerId, roundId, takeFeatures);

export function submitAll(ctx: Ctx) {
  const { host, guests } = ctx;
  for (const { playerId } of [host, ...guests]) submitTake(ctx, playerId);
}

export const takePath = ({ room, roundId }: Ctx, playerId: string) =>
  `/rooms/${room.code}/rounds/${roundId}/takes/${playerId}.mp3`;

export async function errorCode(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

export function chunked(bytes: number) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
}
