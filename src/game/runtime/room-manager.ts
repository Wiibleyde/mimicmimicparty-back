import { env } from "../../lib/env";
import type { GameMode } from "../core/types";
import { classicMode } from "../modes/classic";
import { type GameModeRegistry, playableModes } from "../modes/game-modes";
import { createFavoriteCommands } from "./favorite-commands";
import { createGameCommands } from "./game-commands";
import type { Room, SoundCatalog } from "./room";
import { createDispatch } from "./room-dispatch";
import { createRoomEvents } from "./room-events";
import { createRoomMembership, generateRoomCode } from "./room-membership";
import { createSessionRegistry } from "./session-registry";
import { createSettingsCommands } from "./settings-commands";

const CONNECT_TIMEOUT_MS = 30_000;
const LOADING_TIMEOUT_MS = 15_000;
const RECONNECT_GRACE_MS = 30_000;

export function createRoomManager(
  soundCatalog: SoundCatalog,
  {
    generateCode = generateRoomCode,
    connectTimeoutMs = CONNECT_TIMEOUT_MS,
    loadingTimeoutMs = LOADING_TIMEOUT_MS,
    reconnectGraceMs = RECONNECT_GRACE_MS,
    startDelayMs = env.roundStartDelayMs,
    mode = classicMode as GameMode,
    modes = playableModes as GameModeRegistry,
    newId = () => crypto.randomUUID(),
    random = Math.random,
  } = {},
) {
  const rooms = new Map<string, Room>();
  const events = createRoomEvents();
  const sessions = createSessionRegistry();
  const dispatch = createDispatch(events.emit, { newId, loadingTimeoutMs, startDelayMs, random });
  const settings = { generateCode, connectTimeoutMs, reconnectGraceMs, mode };

  return {
    ...createRoomMembership({ rooms, events, sessions, dispatch, settings }),
    ...createGameCommands({ rooms, events, dispatch, soundCatalog, random }),
    ...createFavoriteCommands({ rooms, dispatch }),
    ...createSettingsCommands({ rooms, events, modes }),
    ...events.subscribe,

    get(code: string): Room | undefined {
      return rooms.get(code);
    },

    count(): number {
      return rooms.size;
    },
  };
}
