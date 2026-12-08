import { describe, expect, test } from "bun:test";
import { evaluateGate, type QualityMetrics } from "./gate";

const passing: QualityMetrics = {
  lineCoveragePercent: 92,
  functionCoveragePercent: 90,
  duplicationPercent: 1,
  securityFindings: 0,
  unusedCode: 4,
};

describe("evaluateGate", () => {
  test("passe quand chaque métrique respecte son seuil", () => {
    expect(evaluateGate(passing).every((condition) => condition.passed)).toBe(true);
  });

  test("échoue sur la couverture, la duplication ou une faille", () => {
    const failed = (metrics: Partial<QualityMetrics>) =>
      evaluateGate({ ...passing, ...metrics })
        .filter((condition) => !condition.passed)
        .map((condition) => condition.metric);
    expect(failed({ lineCoveragePercent: 79.9 })).toEqual(["lineCoveragePercent"]);
    expect(failed({ duplicationPercent: 3.1 })).toEqual(["duplicationPercent"]);
    expect(failed({ securityFindings: 1 })).toEqual(["securityFindings"]);
  });

  test("échoue quand un rapport manque", () => {
    const conditions = evaluateGate({ ...passing, duplicationPercent: null });
    expect(conditions.find((c) => c.metric === "duplicationPercent")?.passed).toBe(false);
  });

  test("le code mort ne bloque pas", () => {
    expect(evaluateGate({ ...passing, unusedCode: 100 }).every((c) => c.passed)).toBe(true);
  });
});
