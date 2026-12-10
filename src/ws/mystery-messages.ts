import type { Phase } from "../game/core/types";
import type { Room } from "../game/runtime/room";
import { takeService } from "../modules/takes/service";
import type { PhaseMystery } from "./protocol";

const RESULT_PHASES: readonly Phase[] = ["results", "funny_vote", "finished"];

/** Le son du round reste caché aux devineurs jusqu'aux résultats : ni identifiant ni URL. */
export function hidesSound({ game }: Room, viewerId: string): boolean {
  const mystery = game.round?.mystery;
  return !!mystery && viewerId !== mystery.imitatorId && !RESULT_PHASES.includes(game.phase);
}

export function phaseMystery(room: Room, viewerId: string): PhaseMystery | null {
  const { phase, round, roundTotals } = room.game;
  const mystery = round?.mystery;
  if (!round || !mystery) return null;
  const over = RESULT_PHASES.includes(phase);
  const names = mystery.choices.map((id) => room.soundNames.get(id) ?? "?");
  return {
    imitatorId: mystery.imitatorId,
    choices: over || viewerId !== mystery.imitatorId ? names : null,
    guessedIds: [...mystery.guesses.keys()],
    ownChoice: mystery.guesses.get(viewerId)?.choice ?? null,
    takeUrl: takeService.mysteryTakeUrl(room),
    answer: over && round.soundId ? mystery.choices.indexOf(round.soundId) : null,
    guesses: over
      ? Object.fromEntries([...mystery.guesses].map(([id, guess]) => [id, guess.choice]))
      : null,
    points: over ? { ...roundTotals.at(-1) } : null,
  };
}
