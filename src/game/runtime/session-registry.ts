import type { Session } from "./room";

export type SessionRegistry = ReturnType<typeof createSessionRegistry>;

export function createSessionRegistry() {
  const pending = new Map<string, Session>();
  const resumable = new Map<string, Session>();

  return {
    issue(session: Session) {
      const token = crypto.randomUUID();
      const sessionToken = crypto.randomUUID();
      pending.set(token, session);
      resumable.set(sessionToken, session);
      return { token, sessionToken };
    },

    consume(token: string): Session | undefined {
      const session = pending.get(token);
      pending.delete(token);
      return session;
    },

    expire(token: string): boolean {
      return pending.delete(token);
    },

    dropPending(playerId: string) {
      for (const [token, session] of pending) {
        if (session.playerId === playerId) pending.delete(token);
      }
    },

    resume(code: string, sessionToken: string): Session | undefined {
      const session = resumable.get(sessionToken);
      return session?.code === code ? session : undefined;
    },

    forget(code: string, playerId?: string) {
      for (const [sessionToken, session] of resumable) {
        if (session.code === code && (playerId === undefined || session.playerId === playerId)) {
          resumable.delete(sessionToken);
        }
      }
    },
  };
}
