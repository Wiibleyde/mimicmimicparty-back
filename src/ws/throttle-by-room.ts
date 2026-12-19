import type { Room } from "../game/runtime/room";

/** Envoie tout de suite, puis au plus une fois par `intervalMs` tant que des changements arrivent. */
export function throttleByRoom(intervalMs: number, send: (room: Room) => void) {
  const changedSince = new Map<string, boolean>();

  return function notify(room: Room) {
    if (changedSince.has(room.code)) {
      changedSince.set(room.code, true);
      return;
    }
    changedSince.set(room.code, false);
    setTimeout(() => {
      const changed = changedSince.get(room.code);
      changedSince.delete(room.code);
      if (changed) notify(room);
    }, intervalMs).unref();
    send(room);
  };
}
