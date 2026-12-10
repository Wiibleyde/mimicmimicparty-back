import type { Room } from "./room";
import type { Dispatch } from "./room-dispatch";
import type { GuessResult } from "./room-results";

export function createMysteryCommands({
  rooms,
  dispatch,
}: {
  rooms: Map<string, Room>;
  dispatch: Dispatch;
}) {
  return {
    guess(code: string, playerId: string, roundId: string, choice: number): GuessResult {
      const room = rooms.get(code);
      const round = room?.game.round;
      if (!room || round?.id !== roundId) return { ok: false, code: "ROUND_NOT_FOUND" };
      if (room.game.phase !== "guessing" || !round.mystery) {
        return { ok: false, code: "INVALID_PHASE" };
      }
      const { mystery } = round;
      if (playerId === mystery.imitatorId || mystery.guesses.has(playerId)) {
        return { ok: false, code: "INVALID_GUESS" };
      }
      if (!Number.isInteger(choice) || choice < 0 || choice >= mystery.choices.length) {
        return { ok: false, code: "INVALID_GUESS" };
      }
      dispatch(room, { type: "guess", playerId, choice });
      return { ok: true };
    },
  };
}
