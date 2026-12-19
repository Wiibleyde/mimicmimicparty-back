import type { Sanction } from "./types";

type SanctionListener = (sanction: Sanction) => void;

export type ModerationEvents = ReturnType<typeof createModerationEvents>;

export function createModerationEvents() {
  const listeners = new Set<SanctionListener>();
  return {
    onSanctioned(listener: SanctionListener) {
      listeners.add(listener);
    },
    sanctioned(sanction: Sanction) {
      for (const listener of listeners) listener(sanction);
    },
  };
}

export const moderationEvents = createModerationEvents();
