import { transition } from "../core/machine";
import type { GameEvent } from "../core/types";
import type { Room } from "./room";
import type { RoomEvents } from "./room-events";

export type Dispatch = (room: Room, event: GameEvent) => void;

export type TransitionSettings = {
  newId: () => string;
  loadingTimeoutMs: number;
  startDelayMs: number;
  random: () => number;
};

export function createDispatch(emit: RoomEvents["emit"], settings: TransitionSettings): Dispatch {
  function dispatch(room: Room, event: GameEvent) {
    const { state, effects } = transition(room.game, event, { now: Date.now(), ...settings });
    room.game = state;
    // Timer posé avant les listeners : un listener qui échoue ou relance dispatch ne doit pas bloquer la salle.
    for (const effect of effects) {
      if (effect.type !== "schedule") continue;
      clearTimeout(room.phaseTimer);
      room.phaseTimer = setTimeout(() => dispatch(room, effect.event), effect.delayMs);
      room.phaseTimer.unref();
    }
    for (const effect of effects) {
      if (effect.type === "phase_changed") emit.phaseChanged(room);
      else if (effect.type === "ready_progress") emit.readyProgress(room);
      else if (effect.type === "votes_changed") emit.votesChanged(room);
    }
  }
  return dispatch;
}
