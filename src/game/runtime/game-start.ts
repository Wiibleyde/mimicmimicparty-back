import { drawChoices, drawSounds, requiredSounds } from "../core/sound-draw";
import type { Room, RoomSettings, SoundCatalog } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { StartOptions, StartRefusal, StartResult } from "./room-results";

export function createStartCommand({
  rooms,
  dispatch,
  soundCatalog,
  random,
}: {
  rooms: Map<string, Room>;
  dispatch: Dispatch;
  soundCatalog: SoundCatalog;
  random: () => number;
}) {
  const starting = new Set<Room>();

  function startable(
    code: string,
    playerId: string,
    settings?: RoomSettings,
  ): { ok: true; room: Room } | StartRefusal {
    const room = rooms.get(code);
    if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
    if (room.game.phase !== "lobby") return { ok: false, code: "GAME_ALREADY_STARTED" };
    if (settings && room.settings !== settings) return { ok: false, code: "PLAYERS_NOT_READY" };
    if (room.players.some((p) => p.id !== room.hostId && !p.lobbyReady)) {
      return { ok: false, code: "PLAYERS_NOT_READY" };
    }
    if (room.players.length < room.game.mode.minPlayers) {
      return { ok: false, code: "NOT_ENOUGH_PLAYERS", minPlayers: room.game.mode.minPlayers };
    }
    return { ok: true, room };
  }

  async function launch(
    { code, settings, hostId, players }: Room,
    { rounds, advance }: StartOptions,
  ): Promise<StartResult> {
    const hostUserId = players.find((p) => p.id === hostId)?.userId ?? null;
    const packIds = settings.packIds.length > 0 ? settings.packIds : undefined;
    const resolved = await soundCatalog.soundPool(packIds, hostUserId);
    // La salle a pu changer pendant chaque lecture du catalogue (départ, réglages).
    const afterPool = startable(code, hostId, settings);
    if (!afterPool.ok) return afterPool;
    if (!resolved.ok) return resolved;
    const pool = resolved.soundIds;
    const base = afterPool.room.game.mode;
    const roundCount = base.mystery ? afterPool.room.players.length : rounds;
    const mode = { ...base, rounds: roundCount ?? base.rounds };
    const soundIds = drawSounds(pool, mode, random);
    if (!soundIds) {
      const required = requiredSounds(mode);
      return { ok: false, code: "NOT_ENOUGH_SOUNDS", available: pool.length, required };
    }
    const choices = mode.mystery && drawChoices(pool, soundIds, mode.mystery.choiceCount, random);
    const [references, soundNames] = await Promise.all([
      soundCatalog.referenceFeatures(soundIds),
      choices ? soundCatalog.soundNames([...new Set(choices.flat())]) : new Map(),
    ]);
    const current = startable(code, hostId, settings);
    if (!current.ok) return current;
    const { room } = current;
    room.references = references;
    room.soundNames = soundNames;
    const playerIds = room.players.map((p) => p.id);
    const mystery = choices ? { order: playerIds.slice(0, mode.rounds), choices } : undefined;
    const { wheel } = settings;
    dispatch(room, {
      type: "start",
      playerIds,
      soundIds,
      rounds: mode.rounds,
      advance,
      wheel,
      mystery,
    });
    return { ok: true, room };
  }

  return {
    async start(code: string, playerId: string, options: StartOptions = {}): Promise<StartResult> {
      const checked = startable(code, playerId);
      if (!checked.ok) return checked;
      const { room } = checked;
      if (starting.has(room)) return { ok: false, code: "GAME_ALREADY_STARTED" };
      starting.add(room);
      try {
        return await launch(room, options);
      } finally {
        starting.delete(room);
      }
    },
  };
}
