import { describe, expect, test } from "bun:test";
import { transition } from "./machine";
import type { Step } from "./machine-fixtures";
import { context, leave, ready, run, submit, tick } from "./machine-fixtures";
import type { GameEvent, GameState } from "./types";

const start: GameEvent = {
  type: "start",
  playerIds: ["a", "b", "c", "d"],
  soundIds: ["sound-0"],
  rounds: 1,
};
const played: Step[] = [
  start,
  "tick",
  ready("a"),
  ready("b"),
  ready("c"),
  ready("d"),
  "tick",
  submit("a", 100, 0),
  submit("b", 100, 0),
  submit("c", 100, 0),
  submit("d", 100, 0),
];
const vote = (playerId: string, targetId: string): GameEvent => ({
  type: "funny_vote",
  playerId,
  targetId,
});

function untilVote(): GameState {
  let { state } = run(played);
  const ctx = context();
  while (state.phase !== "funny_vote") state = transition(state, tick(state), ctx).state;
  return state;
}

const voting = (...events: GameEvent[]) =>
  events.reduce((state, event) => transition(state, event, context()).state, untilVote());

describe("vote du plus drôle", () => {
  test("s'ouvre après les résultats du dernier round", () => {
    const state = untilVote();
    expect(state.phase).toBe("funny_vote");
    expect(state.round?.deadline).toBe(1_000 + state.mode.durations.funnyVoteMs);
  });

  test("refuse un vote pour soi ou pour un inconnu, et accepte un changement d'avis", () => {
    const refused = voting(vote("a", "a"), vote("a", "z"), vote("z", "a"));
    expect(refused.funnyVotes).toEqual(new Map());
    const changed = voting(vote("a", "b"), vote("a", "c"));
    expect(changed.funnyVotes).toEqual(new Map([["a", "c"]]));
  });

  test("ignore le vote hors de la phase", () => {
    const { state } = run([...played, vote("a", "b")]);
    expect(state.funnyVotes).toEqual(new Map());
  });

  test("se ferme quand tout le monde a voté et attribue le titre au plus voté", () => {
    const state = voting(vote("a", "b"), vote("c", "b"), vote("b", "a"), vote("d", "b"));
    expect(state.phase).toBe("finished");
    expect(state.titles).toEqual([{ id: "funniest", playerIds: ["b"] }]);
  });

  test("partage le titre en cas d'égalité", () => {
    const state = voting(vote("a", "b"), vote("b", "c"), vote("c", "d"), vote("d", "a"));
    expect(state.titles).toEqual([{ id: "funniest", playerIds: ["a", "b", "c", "d"] }]);
  });

  test("clôture à l'échéance sans vote : pas de titre", () => {
    const state = untilVote();
    const closed = transition(state, tick(state), context()).state;
    expect(closed.phase).toBe("finished");
    expect(closed.titles).toEqual([]);
  });

  test("ne compte pas les votes d'un joueur parti, ni ceux reçus par lui", () => {
    const state = voting(vote("a", "b"), vote("c", "b"), leave("c"), leave("b"));
    expect(state.titles).toEqual([]);
  });

  test("ignore les votes visant un joueur parti sans clore le vote", () => {
    const state = voting(vote("a", "c"), vote("b", "c"), leave("c"));
    expect(state.phase).toBe("funny_vote");
    expect(state.funnyVotes).toEqual(new Map());
  });

  test("clôt le vote sur next de l'hôte", () => {
    const state = voting(vote("a", "b"), { type: "next" });
    expect(state.phase).toBe("finished");
    expect(state.titles).toEqual([{ id: "funniest", playerIds: ["b"] }]);
  });

  test("se ferme quand le dernier votant manquant part", () => {
    const state = voting(vote("a", "b"), vote("b", "a"), vote("c", "a"), leave("d"));
    expect(state.phase).toBe("finished");
  });

  test("saute le vote quand il reste moins de trois joueurs", () => {
    for (const playerIds of [["a"], ["a", "b"]]) {
      const ids = [...playerIds];
      const steps: Step[] = [
        { ...start, playerIds: ids },
        "tick",
        ...ids.map(ready),
        "tick",
        ...ids.map((id) => submit(id)),
      ];
      let { state } = run(steps);
      while (state.phase !== "finished") {
        expect(state.phase).not.toBe("funny_vote");
        state = transition(state, tick(state), context()).state;
      }
      expect(state.titles.some((title) => title.id === "funniest")).toBe(false);
    }
  });

  test("clôt le vote quand un joueur part et qu'il n'en reste que deux", () => {
    const state = voting(vote("a", "b"), leave("c"), leave("d"));
    expect(state.phase).toBe("finished");
  });
});
