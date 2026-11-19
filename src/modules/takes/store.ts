type RoundTakes = { roundId: string; takes: Map<string, ArrayBuffer | null> };

export type TakeStore = ReturnType<typeof createTakeStore>;

/** Une salle ne garde que les prises d'un round. `null` : prise réservée, conversion en cours. */
export function createTakeStore() {
  const rooms = new Map<string, RoundTakes>();

  const takesOf = (code: string, roundId: string) => {
    const entry = rooms.get(code);
    return entry?.roundId === roundId ? entry.takes : undefined;
  };

  return {
    claim(code: string, roundId: string, playerId: string): boolean {
      let takes = takesOf(code, roundId);
      if (!takes) {
        takes = new Map();
        rooms.set(code, { roundId, takes });
      }
      if (takes.has(playerId)) return false;
      takes.set(playerId, null);
      return true;
    },

    save(code: string, roundId: string, playerId: string, mp3: ArrayBuffer): boolean {
      const takes = takesOf(code, roundId);
      if (!takes?.has(playerId)) return false;
      takes.set(playerId, mp3);
      return true;
    },

    release(code: string, roundId: string, playerId: string) {
      takesOf(code, roundId)?.delete(playerId);
    },

    get(code: string, roundId: string, playerId: string): ArrayBuffer | undefined {
      return takesOf(code, roundId)?.get(playerId) ?? undefined;
    },

    clear(code: string) {
      rooms.delete(code);
    },
  };
}
