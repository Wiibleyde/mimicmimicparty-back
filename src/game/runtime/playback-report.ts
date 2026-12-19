import type { Room } from "./room";
import type { PlaybackResult } from "./room-results";

export function recordPlayback(
  room: Room | undefined,
  playerId: string,
  roundId: string,
  playedAt: number,
): PlaybackResult {
  const round = room?.game.round;
  if (
    !room ||
    round?.id !== roundId ||
    round.startAt === undefined ||
    room.game.phase === "wheel"
  ) {
    return { ok: false, code: "ROUND_NOT_FOUND" };
  }
  if (round.skippedIds.has(playerId)) return { ok: false, code: "PLAYER_SKIPPED" };
  const { startAt } = round;
  if (room.playback?.roundId !== roundId || room.playback.startAt !== startAt) {
    room.playback = { roundId, startAt, playedAt: new Map() };
  }
  room.playback.playedAt.set(playerId, playedAt);
  const players = [...room.playback.playedAt].map(([id, at]) => ({
    playerId: id,
    deltaMs: at - startAt,
  }));
  const deltas = players.map((p) => p.deltaMs);
  const spreadMs = Math.max(...deltas) - Math.min(...deltas);
  return { ok: true, room, report: { roundId, startAt, players, spreadMs } };
}
