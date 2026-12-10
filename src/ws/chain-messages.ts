import { activePlayerId, chainLinks } from "../game/core/chain-selectors";
import type { Room } from "../game/runtime/room";
import { playbackPath } from "../modules/sounds/service";
import { takeService } from "../modules/takes/service";
import type { PhaseChain } from "./protocol";

function sourceUrl(room: Room): string | null {
  const soundId = room.game.round?.soundId;
  const originalUrl = soundId ? playbackPath(soundId) : null;
  return takeService.sourceTakeUrl(room) ?? originalUrl;
}

export function phaseChain(room: Room): PhaseChain | null {
  if (!room.game.round?.chain) return null;
  const active = activePlayerId(room.game);
  return {
    activePlayerId: active,
    sourceUrl: active ? sourceUrl(room) : null,
    links: chainLinks(room.game).map(({ revealed, ...link }) => ({
      ...link,
      takeUrl: revealed ? takeService.revealedTakeUrlOf(room, link.playerId) : null,
    })),
  };
}
