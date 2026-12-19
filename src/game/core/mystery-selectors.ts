import { activePlayerId, isTurnPhase } from "./chain-selectors";
import type { GameState, MysteryRound, Phase } from "./types";

/** Joueur dont c'est le tour : maillon actif de la chaîne, ou imitateur du Son mystère. */
export function turnPlayerId(state: GameState): string | null {
  const mystery = state.round?.mystery;
  if (mystery) return isTurnPhase(state.phase) ? mystery.imitatorId : null;
  return activePlayerId(state);
}

export const isBeforeGuessing = (phase: Phase) => phase === "wheel" || isTurnPhase(phase);

/** Premier round à partir de `from` qui peut se jouer : en Son mystère, son imitateur est encore là. */
export function nextRoundIndex(state: GameState, from: number): number | null {
  for (let index = from; index < state.rounds; index++) {
    const imitatorId = state.mystery?.order[index];
    if (!state.mystery || (imitatorId && state.playerIds.includes(imitatorId))) return index;
  }
  return null;
}

export const guesserIds = (state: GameState, mystery: MysteryRound) =>
  state.playerIds.filter((id) => id !== mystery.imitatorId);

export const allGuessed = (state: GameState, mystery: MysteryRound) =>
  guesserIds(state, mystery).every((id) => mystery.guesses.has(id));

export function canGuess({ phase, round, playerIds }: GameState, playerId: string, choice: number) {
  const mystery = round?.mystery;
  if (phase !== "guessing" || !mystery || !playerIds.includes(playerId)) return false;
  if (playerId === mystery.imitatorId || mystery.guesses.has(playerId)) return false;
  return Number.isInteger(choice) && choice >= 0 && choice < mystery.choices.length;
}

export const answerIndex = (soundId: string | null, mystery: MysteryRound) =>
  soundId === null ? -1 : mystery.choices.indexOf(soundId);
