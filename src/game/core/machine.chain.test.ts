import { describe, expect, test } from "bun:test";
import type { SoundFeatures } from "../scoring/features";
import { activePlayerId, chainLinks, chainSourceId } from "./chain-selectors";
import { initialState } from "./machine";
import { context, leave, mode, ready, run, type Step } from "./machine-fixtures";
import type { GameEvent, GameState } from "./types";

const telephone = initialState({ ...mode, id: "telephone", minPlayers: 3 });
const start: GameEvent = { type: "start", playerIds: ["a", "b", "c"], soundIds: ["s0", "s1"] };
const features: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 10,
  durationMs: 0,
  pitch: [],
  onsets: [],
};

const link = (
  playerId: string,
  durationMs = 100,
  total = 60,
  originalTotal = 40,
  hasAudio = true,
): GameEvent => ({
  type: "submit",
  playerId,
  durationMs,
  score: { total, pitch: total, rhythm: null },
  chain: {
    originalScore: { total: originalTotal, pitch: null, rhythm: null },
    features,
    hasAudio,
  },
});

const play = (steps: Step[]) => run(steps, context(), telephone);
const turn = (state: GameState) => ({ phase: state.phase, active: activePlayerId(state) });

describe("transition en mode Téléphone sans fil", () => {
  test("tire l'ordre de la chaîne dès la roue", () => {
    const { state } = play([start]);
    expect(state.phase).toBe("wheel");
    expect(state.round?.chain?.order).toEqual(["a", "b", "c"]);
    expect(activePlayerId(state)).toBeNull();
  });

  test("fait jouer chaque maillon à son tour, à l'écoute du précédent", () => {
    const first = play([start, "tick"]);
    expect(turn(first.state)).toEqual({ phase: "loading", active: "a" });

    const ignored = play([start, "tick", ready("b")]);
    expect(ignored.state.phase).toBe("loading");

    const listening = play([start, "tick", ready("a")]);
    expect(listening.state.round).toMatchObject({ startAt: 1_010, deadline: 1_110 });

    const second = play([start, "tick", ready("a"), "tick", link("b"), link("a", 150)]);
    expect(turn(second.state)).toEqual({ phase: "loading", active: "b" });
    expect(second.state.round && chainSourceId(second.state.round)).toBe("a");

    const heard = play([start, "tick", ready("a"), "tick", link("a", 150), ready("b")]);
    expect(heard.state.round).toMatchObject({ startAt: 1_010, deadline: 1_010 + 150 + 5 });
  });

  test("révèle les maillons dans l'ordre de la chaîne, l'original avant le premier", () => {
    const { state } = play([
      start,
      "tick",
      ...["a", "b", "c"].flatMap((id): Step[] => [ready(id), "tick", link(id, 100)]),
    ]);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["a", "b", "c"] } });
    expect(state.round?.deadline).toBe(1_000 + 100 + 100 + 30);

    const second = run(["tick"], context(), state);
    expect(second.state.round?.deadline).toBe(1_000 + 100 + 30);
  });

  test("un maillon sans audio stocké est révélé mais ne sert pas de source", () => {
    const { state } = play([
      start,
      "tick",
      ready("a"),
      "tick",
      link("a", 120),
      ready("b"),
      "tick",
      link("b", 100, 60, 40, false),
      ready("c"),
    ]);
    expect(state.round && chainSourceId(state.round)).toBe("a");
    expect(state.round).toMatchObject({ startAt: 1_010, deadline: 1_010 + 120 + 5 });
    expect(chainLinks(state).map((l) => l.sourcePlayerId)).toEqual([null, "a", "a"]);
  });

  test("passe au maillon suivant sur un chargement ou une imitation manqués", () => {
    const { state } = play([start, "tick", "tick", ready("b"), "tick", "tick"]);
    expect(turn(state)).toEqual({ phase: "loading", active: "c" });
    expect(state.round && chainSourceId(state.round)).toBeNull();
    expect(chainLinks(state).map((l) => l.status)).toEqual(["missed", "missed", "active"]);
  });

  test("le départ du joueur actif passe la main, celui d'un joueur en attente le saute", () => {
    const active = play([start, "tick", ready("a"), leave("a")]);
    expect(turn(active.state)).toEqual({ phase: "loading", active: "b" });

    const waiting = play([start, "tick", leave("b"), ready("a"), "tick", link("a")]);
    expect(turn(waiting.state)).toEqual({ phase: "loading", active: "c" });
    const gone = play([start, "tick", leave("c")]);
    expect(chainLinks(gone.state).map((l) => l.status)).toEqual(["active", "waiting", "missed"]);
  });

  test("aucun maillon réussi : résultats directement", () => {
    const { state } = play([start, "tick", "tick", "tick", "tick"]);
    expect(state.phase).toBe("results");
  });

  test("ne montre les scores d'un maillon qu'une fois révélé", () => {
    const { state } = play([
      start,
      "tick",
      ready("a"),
      "tick",
      link("a", 100, 70, 70),
      ready("b"),
      "tick",
      link("b", 100, 80, 50),
      "tick",
    ]);
    expect(state.phase).toBe("reveal");
    expect(chainLinks(state)).toEqual([
      {
        playerId: "a",
        sourcePlayerId: null,
        status: "done",
        revealed: true,
        originalScore: 70,
        previousScore: 70,
      },
      {
        playerId: "b",
        sourcePlayerId: "a",
        status: "done",
        revealed: false,
        originalScore: null,
        previousScore: null,
      },
      {
        playerId: "c",
        sourcePlayerId: "b",
        status: "missed",
        revealed: false,
        originalScore: null,
        previousScore: null,
      },
    ]);
    const results = run(["tick", "tick"], context(), state);
    expect(results.state.phase).toBe("results");
    expect(chainLinks(results.state).map((l) => l.originalScore)).toEqual([70, 50, null]);
    expect(results.state.roundTotals).toEqual([{ a: 70, b: 80 }]);
  });
});
