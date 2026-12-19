import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import { context, imitating, leave, mode, revealing, run, type Step } from "./machine-fixtures";
import { visibleScores } from "./selectors";
import type { GameState } from "./types";
import { voteCounts, voteWinnerIds } from "./vote-selectors";

const lobby = initialState({ ...mode, id: "public_vote" });
const open = { type: "open_vote", durationMs: 30_000 } as const;
const afterReveals: Step[] = [...revealing, "tick", "tick"];
const play = (...steps: Step[]) => run([...afterReveals, ...steps], context(), lobby);

const withBallots = (state: GameState, ballots: [string, string][]): GameState => ({
  ...state,
  round: state.round && {
    ...state.round,
    vote: { status: "open", ballots: new Map(ballots) },
  },
});

describe("vote du public", () => {
  test("après le dernier reveal, attend l'hôte sans minuteur, avec les scores visibles", () => {
    const { state, effects } = play();
    expect(state.phase).toBe("voting");
    expect(state.round?.vote?.status).toBe("pending");
    expect(state.round?.deadline).toBeUndefined();
    expect(effects).toEqual([{ type: "phase_changed" }]);
    expect(visibleScores(state)).toEqual({ a: 50, b: 50 });
  });

  test("le mode classique ne passe pas par le vote", () => {
    const { state } = run(afterReveals);
    expect(state.phase).toBe("results");
    expect(state.round?.vote).toBeUndefined();
  });

  test("sans aucune prise à départager, passe directement aux résultats", () => {
    expect(run([...imitating, "tick"], context(), lobby).state.phase).toBe("results");
  });

  test("l'ouverture pose une échéance, une seule fois, et le minuteur clôture", () => {
    const { state, effects } = play(open);
    expect(state.round).toMatchObject({ deadline: 31_000, vote: { status: "open" } });
    expect(effects).toContainEqual({
      type: "schedule",
      delayMs: 30_000,
      event: { type: "timeout", phase: "voting", stepId: state.round?.stepId ?? "" },
    });
    expect(transition(state, open, context()).effects).toEqual([]);

    const closed = play(open, "tick").state;
    expect(closed.phase).toBe("results");
    expect(closed.round?.vote?.status).toBe("closed");
  });

  test("le vote ne s'ouvre pas pendant les imitations", () => {
    expect(run([...imitating, open], context(), lobby).state.phase).toBe("imitating");
  });

  test("désigne le gagnant à la clôture, plusieurs en cas d'égalité, aucun sans vote", () => {
    const opened = play(open).state;
    const close = (ballots: [string, string][]) =>
      transition(withBallots(opened, ballots), { type: "next" }, context()).state;
    const majority: [string, string][] = [
      ["s1", "b"],
      ["s2", "b"],
      ["s3", "a"],
    ];
    expect(voteWinnerIds(withBallots(opened, majority))).toEqual([]);
    expect(voteCounts(close(majority))).toEqual({ a: 1, b: 2 });
    expect(voteWinnerIds(close(majority))).toEqual(["b"]);
    expect(voteWinnerIds(close(majority.slice(1))).sort()).toEqual(["a", "b"]);
    expect(voteWinnerIds(close([]))).toEqual([]);
  });

  test("un vote par spectateur, modifiable, seulement pour un candidat et pendant l'ouverture", () => {
    const vote = (voterId: string, targetId: string) =>
      ({ type: "vote", voterId, targetId }) as const;
    expect(voteCounts(play(vote("s1", "a")).state)).toEqual({ a: 0, b: 0 });
    const { state, effects } = play(open, vote("s1", "a"), vote("s2", "a"), vote("s1", "b"));
    expect(voteCounts(state)).toEqual({ a: 1, b: 1 });
    expect(effects).toEqual([{ type: "votes_changed" }]);
    expect(transition(state, vote("s3", "inconnu"), context()).effects).toEqual([]);
    const closed = play(open, "tick", vote("s1", "a"));
    expect(voteCounts(closed.state)).toEqual({ a: 0, b: 0 });
  });

  test("le départ d'un candidat annule ses votes, et clôture s'il n'en reste aucun", () => {
    const opened = withBallots(play(open).state, [
      ["s1", "a"],
      ["s2", "b"],
    ]);
    const left = transition(opened, leave("a"), context());
    expect(left.state.phase).toBe("voting");
    expect(voteCounts(left.state)).toEqual({ b: 1 });
    expect(left.effects).toEqual([{ type: "phase_changed" }]);
    expect(transition(left.state, leave("b"), context()).state.phase).toBe("results");
  });

  test("le round suivant repart d'un vote fermé et vide", () => {
    const { state } = play(open, "tick", "tick");
    expect(state).toMatchObject({ phase: "wheel", round: { index: 1 } });
    expect(state.round?.vote).toEqual({ status: "pending", ballots: new Map() });
  });
});
