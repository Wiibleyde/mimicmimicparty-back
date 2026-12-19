import { env } from "../../lib/env";
import { gameModes } from "../modes/game-modes";
import { createFavoriteCommands } from "./favorite-commands";
import { createGameCommands } from "./game-commands";
import { createMysteryCommands } from "./mystery-commands";
import { createOverlayAccess } from "./overlay-access";
import type { Room, SoundCatalog } from "./room";
import { createDispatch } from "./room-dispatch";
import { createRoomEvents } from "./room-events";
import { createRoomMembership, generateRoomCode } from "./room-membership";
import { createSessionRegistry } from "./session-registry";
import { createSettingsCommands } from "./settings-commands";
import { createSpectatorMembership } from "./spectator-membership";
import { createVoiceCommands } from "./voice-commands";
import { createVoteCommands } from "./vote-commands";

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
    modes = gameModes,
    newId = () => crypto.randomUUID(),
    random = Math.random,
  } = {},
) {
  const rooms = new Map<string, Room>();
  const events = createRoomEvents();
  const sessions = createSessionRegistry();
  const dispatch = createDispatch(events.emit, { newId, loadingTimeoutMs, startDelayMs, random });
  const settings = { generateCode, connectTimeoutMs, reconnectGraceMs, mode: modes.classic };

  return {
    ...createRoomMembership({ rooms, events, sessions, dispatch, settings }),
    ...createGameCommands({ rooms, events, dispatch, soundCatalog, random }),
    ...createFavoriteCommands({ rooms, dispatch }),
    ...createMysteryCommands({ rooms, dispatch }),
    ...createSettingsCommands({ rooms, events, modes }),
    ...createSpectatorMembership({ rooms, events }),
    ...createVoteCommands({ rooms, dispatch }),
    ...createVoiceCommands({ rooms, events }),
    ...createOverlayAccess({ rooms }),
    ...events.subscribe,

    get(code: string): Room | undefined {
      return rooms.get(code);
    },

    count(): number {
      return rooms.size;
    },
  };
}
