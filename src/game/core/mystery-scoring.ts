import type { RoundTotals } from "./leaderboard";
import { answerIndex, guesserIds } from "./mystery-selectors";
import type { GameRound, GameState, MysteryRules } from "./types";
import { applyRuleToPoints } from "./wheel-rules";

/** Plus le devineur répond vite après le début de la devinette, plus il marque. */
function guesserPoints(rules: MysteryRules, elapsedMs: number): number {
  const left = Math.min(1, Math.max(0, 1 - elapsedMs / rules.guessingMs));
  const { guesserMaxPoints: max, guesserMinPoints: min } = rules;
  return Math.round(min + (max - min) * left);
}

/** L'imitateur marque selon la part des devineurs présents qui ont trouvé. */
export function mysteryPoints(state: GameState, round: GameRound): RoundTotals {
  const rules = state.mode.mystery;
  const { mystery } = round;
  if (!rules || !mystery) return {};
  const answer = answerIndex(round.soundId, mystery);
  const guessers = guesserIds(state, mystery);
  const points: Record<string, number> = {};
  let finders = 0;
  for (const id of guessers) {
    const guess = mystery.guesses.get(id);
    if (guess?.choice !== answer) {
      points[id] = 0;
      continue;
    }
    finders++;
    points[id] = guesserPoints(rules, guess.at - (round.startAt ?? guess.at));
  }
  points[mystery.imitatorId] =
    guessers.length > 0 ? Math.round((rules.imitatorMaxPoints * finders) / guessers.length) : 0;
  return Object.fromEntries(
    Object.entries(points).map(([id, value]) => [id, applyRuleToPoints(round.rule, value)]),
  );
}
