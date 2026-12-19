export type Presence = ReturnType<typeof createPresence>;

export function createPresence() {
  const connections = new Map<string, number>();
  return {
    connect(userId: string): boolean {
      const count = (connections.get(userId) ?? 0) + 1;
      connections.set(userId, count);
      return count === 1;
    },
    disconnect(userId: string): boolean {
      const count = (connections.get(userId) ?? 0) - 1;
      if (count > 0) {
        connections.set(userId, count);
        return false;
      }
      return connections.delete(userId);
    },
    isOnline(userId: string): boolean {
      return connections.has(userId);
    },
  };
}

export const presence = createPresence();
