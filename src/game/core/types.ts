import type { SoundFeatures } from "../scoring/features";
import type { TakeScore } from "../scoring/take";
import type { RoundTotals } from "./leaderboard";
import type { GameTitle, RoundTakes } from "./titles";
import type { WheelRuleId } from "./wheel-rules";

export type Phase =
  | "lobby"
  | "wheel"
  | "loading"
  | "listening"
  | "imitating"
  | "guessing"
  | "reveal"
  | "voting"
  | "results"
  | "funny_vote"
  | "finished";

export type GameModeId = "classic" | "telephone" | "public_vote" | "mystery";

/** Son mystère : durée de la devinette, nombre de choix et barème des points. */
export type MysteryRules = {
  guessingMs: number;
  choiceCount: number;
  guesserMaxPoints: number;
  guesserMinPoints: number;
  imitatorMaxPoints: number;
};

export type GameMode = {
  id: GameModeId;
  rounds: number;
  minPlayers: number;
  uniqueSounds: boolean;
  mystery?: MysteryRules;
  durations: {
    wheelMs: number;
    listeningMs: number;
    countdownMs: number;
    imitatingMs: number;
    submitGraceMs: number;
    revealPaddingMs: number;
    takeListeningPaddingMs: number;
    resultsMs: number;
    funnyVoteMs: number;
  };
};

export type ChainState = {
  order: readonly string[];
  activeIndex: number;
  originalScores: Readonly<Record<string, TakeScore>>;
  features: ReadonlyMap<string, SoundFeatures>;
  /** Maillons dont l'audio est stocké : seuls eux peuvent servir de source. */
  audioIds: ReadonlySet<string>;
};

type MysteryGuess = { choice: number; at: number };

/** `choices` : sons proposés aux devineurs, dans l'ordre affiché ; le son du round en fait partie. */
export type MysteryRound = {
  imitatorId: string;
  choices: readonly string[];
  guesses: ReadonlyMap<string, MysteryGuess>;
};

type MysteryGame = {
  order: readonly string[];
  choices: readonly (readonly string[])[];
};

export type AdvanceMode = "auto" | "manual";

/** Vote du public : `pending` tant que l'hôte ne l'a pas ouvert. `ballots` : spectateur -> joueur choisi. */
export type VoteState = {
  status: "pending" | "open" | "closed";
  ballots: ReadonlyMap<string, string>;
};

export type GameRound = {
  id: string;
  index: number;
  soundId: string | null;
  /** `null` quand la partie se joue sans la roue. */
  rule: WheelRuleId | null;
  readyIds: ReadonlySet<string>;
  takeDurationsMs: ReadonlyMap<string, number>;
  skippedIds: ReadonlySet<string>;
  revealOrder: readonly string[];
  revealIndex: number;
  maxRevealIndex: number;
  favorites: ReadonlyMap<string, string>;
  stepId?: string;
  startAt?: number;
  deadline?: number;
  scores: Readonly<Record<string, TakeScore>>;
  offsetsMs: Readonly<Record<string, number | null>>;
  chain?: ChainState;
  mystery?: MysteryRound;
  vote?: VoteState;
};

export type GameState = {
  phase: Phase;
  mode: GameMode;
  rounds: number;
  advance: AdvanceMode;
  wheel: boolean;
  playerIds: readonly string[];
  soundIds: readonly string[];
  roundTotals: readonly RoundTotals[];
  roundFavorites: readonly RoundTotals[];
  roundTakes: readonly RoundTakes[];
  funnyVotes: ReadonlyMap<string, string>;
  titles: readonly GameTitle[];
  mystery?: MysteryGame;
  round?: GameRound;
};

export type ChainSubmission = {
  originalScore: TakeScore;
  features: SoundFeatures;
  hasAudio: boolean;
};

export type GameEvent =
  | {
      type: "start";
      playerIds: string[];
      soundIds: string[];
      rounds?: number;
      mystery?: MysteryGame;
      advance?: AdvanceMode;
      wheel?: boolean;
    }
  | { type: "ready"; playerId: string }
  | {
      type: "submit";
      playerId: string;
      durationMs: number;
      score: TakeScore;
      /** Retard moyen des attaques sur le son écouté, négatif en avance. */
      offsetMs?: number | null;
      chain?: ChainSubmission;
      hasAudio?: boolean;
    }
  | { type: "player_left"; playerId: string }
  | { type: "play_again" }
  | { type: "next" }
  | { type: "reveal_player"; playerId: string }
  | { type: "favorite"; playerId: string; targetId: string }
  | { type: "funny_vote"; playerId: string; targetId: string }
  | { type: "guess"; playerId: string; choice: number }
  | { type: "open_vote"; durationMs: number }
  | { type: "vote"; voterId: string; targetId: string }
  | { type: "timeout"; phase: Phase; stepId: string };

type Effect =
  | { type: "phase_changed" }
  | { type: "ready_progress" }
  | { type: "votes_changed" }
  | { type: "schedule"; delayMs: number; event: GameEvent };

export type TransitionContext = {
  now: number;
  newId: () => string;
  loadingTimeoutMs: number;
  startDelayMs: number;
  random: () => number;
};

export type Transition = { state: GameState; effects: Effect[] };
