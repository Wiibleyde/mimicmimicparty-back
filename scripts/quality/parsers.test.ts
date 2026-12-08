import { describe, expect, test } from "bun:test";
import { parseJscpd, parseKnip, parseLcov, parseSemgrep } from "./parsers";

describe("parseLcov", () => {
  test("additionne les lignes et fonctions de tous les fichiers", () => {
    const lcov = [
      "SF:src/a.ts",
      "FNF:4",
      "FNH:3",
      "LF:10",
      "LH:9",
      "end_of_record",
      "SF:src/b.ts",
      "FNF:0",
      "FNH:0",
      "LF:10",
      "LH:7",
      "end_of_record",
    ].join("\n");
    expect(parseLcov(lcov)).toEqual({ lineCoveragePercent: 80, functionCoveragePercent: 75 });
  });

  test("renvoie null sans ligne instrumentée", () => {
    expect(parseLcov("")).toEqual({ lineCoveragePercent: null, functionCoveragePercent: null });
  });
});

describe("parseurs de rapports", () => {
  test("jscpd : pourcentage de lignes dupliquées", () => {
    expect(parseJscpd({ statistics: { total: { percentage: 2.5 } } })).toBe(2.5);
  });

  test("Semgrep : ne compte que les sévérités ERROR et WARNING", () => {
    const results = ["ERROR", "WARNING", "INFO"].map((severity) => ({ extra: { severity } }));
    expect(parseSemgrep({ results })).toBe(2);
  });

  test("knip : compte chaque élément signalé, toutes catégories confondues", () => {
    const issues = [
      { file: "src/a.ts", exports: [{ name: "a" }, { name: "b" }], types: [], files: [] },
      { file: "package.json", devDependencies: [{ name: "x" }], exports: [] },
    ];
    expect(parseKnip({ issues })).toBe(3);
  });
});
