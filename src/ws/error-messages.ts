import type { StartRefusal } from "../game/runtime/room-results";

const PLAYER_SKIPPED_MESSAGE = "Joueur exclu de ce round, pas prêt à temps";

export const startErrors = {
  NOT_HOST: "Seul l'hôte peut lancer la partie",
  GAME_ALREADY_STARTED: "La partie est déjà lancée",
  PLAYERS_NOT_READY: "Tous les joueurs doivent être prêts",
} as const;

export const settingsErrors = {
  NOT_HOST: "Seul l'hôte peut changer les réglages de la partie",
  GAME_ALREADY_STARTED: startErrors.GAME_ALREADY_STARTED,
  MODE_UNAVAILABLE: "Ce mode de jeu n'est pas encore jouable",
} as const;

const packErrors = {
  PACK_UNAVAILABLE:
    "Un des packs choisis n'existe pas, n'est plus publié ou n'est pas partagé avec l'hôte",
  PACK_LOCKED: "Un des packs choisis vient de la boutique : l'hôte doit d'abord l'obtenir",
} as const;

export const playAgainErrors = {
  NOT_HOST: "Seul l'hôte peut relancer une partie",
  INVALID_PHASE: "La partie n'est pas terminée",
} as const;

export const nextErrors = {
  NOT_HOST: "Seul l'hôte peut passer à la suite",
  INVALID_PHASE: "Rien à passer en dehors du reveal, des votes et des résultats",
} as const;

export const voteControlErrors = {
  NOT_HOST: "Seul l'hôte peut ouvrir ou clôturer le vote",
  ROUND_NOT_FOUND: "Aucun round en cours avec cet id",
  INVALID_PHASE:
    "Le vote s'ouvre une fois, après les imitations, et se clôture quand il est ouvert",
} as const;

export const voteErrors = {
  ROUND_NOT_FOUND: "Aucun round en cours avec cet id",
  INVALID_PHASE: "Le vote n'est pas ouvert",
  INVALID_VOTE: "Choisis une des imitations proposées au vote",
} as const;

export const revealPlayerErrors = {
  NOT_HOST: "Seul l'hôte peut choisir le joueur révélé",
  INVALID_PHASE: "Aucun reveal en cours",
  INVALID_REVEAL_TARGET: "Ce joueur n'est ni déjà révélé ni le prochain à révéler",
} as const;

export const favoriteErrors = {
  UNKNOWN_ROUND: "Aucun round en cours avec cet id",
  VOTE_CLOSED: "Le vote n'est ouvert que pendant le reveal et le vote du plus drôle",
  INVALID_TARGET: "Choisis la prise déjà révélée d'un joueur présent, pas la tienne",
  INVALID_FUNNY_TARGET: "Choisis un autre joueur présent, pas toi",
} as const;

export const replayErrors = {
  NOT_HOST: "Seul l'hôte peut lancer le replay pour toute la salle",
  NOT_FINISHED: "Le replay n'est disponible qu'en fin de partie",
  UNKNOWN_TAKE: "Cette imitation n'est pas ou plus conservée",
} as const;

export const submitErrors = {
  ROUND_NOT_FOUND: "Aucun round avec cet id",
  INVALID_PHASE: "Le round n'est pas en phase d'imitation",
  PLAYER_SKIPPED: PLAYER_SKIPPED_MESSAGE,
  NOT_YOUR_TURN: "Ce n'est pas ton tour d'imiter",
} as const;

export const guessErrors = {
  ROUND_NOT_FOUND: "Aucun round avec cet id",
  INVALID_PHASE: "Le round n'est pas en phase de devinette",
  INVALID_GUESS: "Réponse refusée : tu as déjà répondu, tu es l'imitateur ou ce choix n'existe pas",
} as const;

export const playbackErrors = {
  ROUND_NOT_FOUND: "Aucun round démarré avec cet id",
  PLAYER_SKIPPED: PLAYER_SKIPPED_MESSAGE,
} as const;

export function startErrorMessage(refusal: StartRefusal, withPacks: boolean): string {
  if (refusal.code === "PACK_UNAVAILABLE" || refusal.code === "PACK_LOCKED") {
    return packErrors[refusal.code];
  }
  if (refusal.code === "NOT_ENOUGH_PLAYERS") {
    return `Il faut au moins ${refusal.minPlayers} joueurs pour ce mode de jeu`;
  }
  if (refusal.code !== "NOT_ENOUGH_SOUNDS") return startErrors[refusal.code];
  const { available, required } = refusal;
  const source = withPacks ? "les packs choisis" : "le catalogue";
  return `Pas assez de sons actifs dans ${source} : ${available} pour ${required} nécessaires`;
}
