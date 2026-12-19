import { limits } from "../../lib/limits";
import type { Room } from "./room";
import type { OverlayTokenResult } from "./room-results";

export function createOverlayAccess({ rooms }: { rooms: Map<string, Room> }) {
  return {
    overlayToken(code: string, playerId: string): OverlayTokenResult {
      const room = rooms.get(code);
      if (!room || room.hostId !== playerId) return { ok: false, code: "NOT_HOST" };
      return { ok: true, token: room.overlay.token };
    },

    connectOverlay(code: string, token: string): string | undefined {
      const overlay = rooms.get(code)?.overlay;
      if (!overlay || overlay.token !== token) return undefined;
      if (overlay.connectedIds.size >= limits.overlaysMax) return undefined;
      const id = crypto.randomUUID();
      overlay.connectedIds.add(id);
      return id;
    },

    disconnectOverlay(code: string, id: string) {
      rooms.get(code)?.overlay.connectedIds.delete(id);
    },
  };
}
