import { errorReporter } from "../../infra/sentry";
import { logger } from "../../lib/logger";
import type { Phase } from "../core/types";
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

  function notifySafely(notify: () => void, tags: { roomCode: string; phase?: Phase }) {
    try {
      notify();
    } catch (err) {
      logger.error({ err, ...tags }, "Game listener failed");
      errorReporter.capture(err, tags);
    }
  }

  function notifyAll(listeners: Set<RoomListener>, room: Room) {
    const tags = { roomCode: room.code, phase: room.game.phase };
    for (const listener of listeners) notifySafely(() => listener(room), tags);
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
        notifyAll(playersListeners, room);
      },
      settingsChanged(room: Room) {
        notifyAll(settingsListeners, room);
      },
      connectionChanged(room: Room, playerId: string, connected: boolean) {
        const tags = { roomCode: room.code, phase: room.game.phase };
        for (const listener of connectionListeners) {
          notifySafely(() => listener(room, playerId, connected), tags);
        }
      },
      phaseChanged(room: Room) {
        notifyAll(phaseListeners, room);
      },
      readyProgress(room: Room) {
        notifyAll(progressListeners, room);
      },
      spectatorsChanged(room: Room) {
        notifyAll(spectatorsListeners, room);
      },
      votesChanged(room: Room) {
        notifyAll(votesListeners, room);
      },
      roomClosed(code: string) {
        for (const listener of closeListeners)
          notifySafely(() => listener(code), { roomCode: code });
      },
    },
  };
}
