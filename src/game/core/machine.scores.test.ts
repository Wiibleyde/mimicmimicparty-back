import { describe, expect, test } from "bun:test";
import { initialState } from "./machine";
import type { Step } from "./machine-fixtures";
import { context, imitating, mode, revealing, run, start, submit } from "./machine-fixtures";
import { revealedScore, visibleScores } from "./selectors";
import type { GameEvent } from "./types";

describe("transition", () => {
  test("garde le score de chaque prise et ne le montre qu'à partir de son reveal", () => {
    const visible: Step[] = [...imitating, submit("a", 120, 70), submit("b", 80, 40)];
    const imitatingState = run([...imitating, submit("a", 120, 70)]).state;
    expect(imitatingState.round?.scores).toEqual({ a: { total: 70, pitch: 70, rhythm: null } });
    expect(visibleScores(imitatingState)).toEqual({});

    expect(revealedScore(imitatingState)).toBeNull();
    const first = run(visible).state;
    expect(visibleScores(first)).toEqual({ a: 70 });
    expect(revealedScore(first)).toEqual({ total: 70, pitch: 70, rhythm: null });
    const second = run(["tick"], context(), first).state;
    expect(visibleScores(second)).toEqual({ a: 70, b: 40 });
    expect(revealedScore(second)).toEqual({ total: 40, pitch: 40, rhythm: null });
    const results = run(["tick"], context(), second).state;
    expect(visibleScores(results)).toEqual({ a: 70, b: 40 });
    expect(revealedScore(results)).toBeNull();
    expect(visibleScores(initialState(mode))).toEqual({});
  });

  test("montre 0 en résultats pour un joueur sans prise", () => {
    const { state } = run([...imitating, submit("a", 100, 70), "tick", "tick"]);
    expect(state.phase).toBe("results");
    expect(visibleScores(state)).toEqual({ a: 70, b: 0 });
  });

  test("ajoute les totaux du round à l'entrée en résultats, jusqu'à la fin de partie", () => {
    const first = run([...revealing, "tick", "tick"]).state;
    expect(first.phase).toBe("results");
    expect(first.roundTotals).toEqual([{ a: 50, b: 50 }]);

    const skipped = run(["tick", "tick", "tick"], context(), first).state;
    expect(skipped.phase).toBe("results");
    expect(skipped.roundTotals).toEqual([{ a: 50, b: 50 }, {}]);
    const finished = run(["tick", "tick"], context(), skipped).state;
    expect(finished).toMatchObject({ phase: "finished", roundTotals: [{ a: 50, b: 50 }, {}] });
  });

  test("alimente aussi les totaux quand l'hôte passe les reveals avec next", () => {
    const next: GameEvent = { type: "next" };
    const { state } = run([...revealing, next, next]);
    expect(state).toMatchObject({ phase: "results", roundTotals: [{ a: 50, b: 50 }] });
  });

  test("repart sans totaux au lancement d'une partie", () => {
    const from = { ...initialState(mode), roundTotals: [{ a: 10 }] };
    expect(run([start], context(), from).state.roundTotals).toEqual([]);
  });
});
