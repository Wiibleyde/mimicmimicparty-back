import { describe, expect, test } from "bun:test";
import { context, imitating, leave, ready, run, start, submit } from "./machine-fixtures";
import { revealedScore, revealedTotal, visibleScores } from "./selectors";

const DOUBLE = 0.2;
const ECHO = 0.3;
const BONUS = 0.5;

const sequence = (values: number[]) => {
  let call = 0;
  return () => values[call++] ?? 0;
};

describe("roue des règles", () => {
  test("tire une règle par round avec le random injecté", () => {
    const ctx = context(1_000, sequence([DOUBLE, BONUS]));
    const first = run([start], ctx).state;
    expect(first).toMatchObject({ phase: "wheel", round: { index: 0, rule: "double" } });

    const second = run(["tick", "tick", "tick"], ctx, first).state;
    expect(second).toMatchObject({ phase: "wheel", round: { index: 1, rule: "bonus" } });
  });

  test("garde la note de la prise et applique la règle au total révélé", () => {
    const cases = [
      [DOUBLE, 80],
      [BONUS, 90],
      [ECHO, 40],
    ] as const;
    for (const [random, total] of cases) {
      const { state } = run(
        [...imitating, submit("a", 100, 40), "tick"],
        context(1_000, () => random),
      );
      expect(state.phase).toBe("reveal");
      expect(revealedScore(state)).toEqual({ total: 40, pitch: 40, rhythm: null });
      expect(revealedTotal(state)).toBe(total);
    }
  });

  test("les totaux du round et le classement comptent le score modifié", () => {
    const steps = [...imitating, submit("a", 100, 40), submit("b", 100, 30), "tick", "tick"];
    const { state } = run(
      steps as Parameters<typeof run>[0],
      context(1_000, () => DOUBLE),
    );
    expect(state).toMatchObject({ phase: "results", roundTotals: [{ a: 80, b: 60 }] });
    expect(visibleScores(state)).toEqual({ a: 80, b: 60 });
    expect(state.round?.scores.a).toEqual({ total: 40, pitch: 40, rhythm: null });
  });

  test("un joueur parti pendant la roue n'est pas attendu au chargement", () => {
    const { state } = run([start, leave("b"), "tick", ready("a")]);
    expect(state).toMatchObject({ phase: "listening", playerIds: ["a"] });
  });
});
