import { describe, expect, test } from "bun:test";
import { NOT_SUBMITTED } from "../scoring/take";
import { applyRule, drawRule, wheelRuleIds } from "./wheel-rules";

describe("règles de la roue", () => {
  test("tire chaque règle du catalogue selon le random", () => {
    const drawn = wheelRuleIds.map((_, i) => drawRule(() => (i + 0.5) / wheelRuleIds.length));
    expect(drawn).toEqual([...wheelRuleIds]);
    expect(drawRule(() => 0.999_999)).toBe("fart");
  });

  test("double ou ajoute des points au total, sans toucher au pitch ni au rythme", () => {
    const score = { total: 35, pitch: 30, rhythm: 50 };
    expect(applyRule("double", score)).toEqual({ ...score, total: 70 });
    expect(applyRule("bonus", score)).toEqual({ ...score, total: 85 });
  });

  test("ne donne pas le bonus à une prise sans score de pitch ni de rythme", () => {
    expect(applyRule("bonus", NOT_SUBMITTED)).toBe(NOT_SUBMITTED);
    expect(applyRule("bonus", { total: 0, pitch: null, rhythm: null })).toEqual(NOT_SUBMITTED);
  });

  test("laisse le score intact pour un sabotage", () => {
    const score = { total: 35, pitch: 30, rhythm: 50 };
    for (const rule of ["saturated", "echo", "transposed", "chopped", "fart"] as const) {
      expect(applyRule(rule, score)).toBe(score);
    }
  });
});
