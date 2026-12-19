import { errorReporter } from "../../infra/sentry";
import { logger } from "../../lib/logger";
import type { Room } from "./room";

type RoomListener = (room: Room) => void;
type ConnectionListener = (room: Room, playerId: string, connected: boolean) => void;
type CloseListener = (code: string) => void;

export type RoomEvents = ReturnType<typeof createRoomEvents>;

export function createRoomEvents() {
  const playersListeners = new Set<RoomListener>();
  const phaseListeners = new Set<RoomListener>();
  const settingsListeners = new Set<RoomListener>();
  const progressListeners = new Set<RoomListener>();
  const spectatorsListeners = new Set<RoomListener>();
  const votesListeners = new Set<RoomListener>();
  const connectionListeners = new Set<ConnectionListener>();
  const closeListeners = new Set<CloseListener>();

  function notifySafely(listener: RoomListener, room: Room) {
    try {
      listener(room);
    } catch (err) {
      const tags = { roomCode: room.code, phase: room.game.phase };
      logger.error({ err, ...tags }, "Game listener failed");
      errorReporter.capture(err, tags);
    }
  }

  return {
    subscribe: {
      onPlayersChange(listener: RoomListener) {
        playersListeners.add(listener);
      },
      onSettingsChange(listener: RoomListener) {
        settingsListeners.add(listener);
      },
      onConnectionChange(listener: ConnectionListener) {
        connectionListeners.add(listener);
      },
      onPhaseChange(listener: RoomListener) {
        phaseListeners.add(listener);
      },
      onSpectatorsChange(listener: RoomListener) {
        spectatorsListeners.add(listener);
      },
      onVotesChange(listener: RoomListener) {
        votesListeners.add(listener);
      },
      onRoomClosed(listener: CloseListener) {
        closeListeners.add(listener);
      },
      onReadyProgress(listener: RoomListener) {
        progressListeners.add(listener);
      },
    },
    emit: {
      playersChanged(room: Room) {
        for (const listener of playersListeners) listener(room);
      },
      settingsChanged(room: Room) {
        for (const listener of settingsListeners) listener(room);
      },
      connectionChanged(room: Room, playerId: string, connected: boolean) {
        for (const listener of connectionListeners) listener(room, playerId, connected);
      },
      phaseChanged(room: Room) {
        for (const listener of phaseListeners) notifySafely(listener, room);
      },
      readyProgress(room: Room) {
        for (const listener of progressListeners) notifySafely(listener, room);
      },
      spectatorsChanged(room: Room) {
        for (const listener of spectatorsListeners) notifySafely(listener, room);
      },
      votesChanged(room: Room) {
        for (const listener of votesListeners) notifySafely(listener, room);
      },
      roomClosed(code: string) {
        for (const listener of closeListeners) listener(code);
      },
    },
  };
}
