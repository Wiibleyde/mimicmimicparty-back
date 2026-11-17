import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  evaluateGate,
  main,
  PR_COMMENT_MARKER,
  parseJscpd,
  parseKnip,
  parseLcov,
  parseSemgrep,
  type QualityMetrics,
  renderBadge,
  renderMarkdown,
} from "./quality-report";

const passing: QualityMetrics = {
  lineCoveragePercent: 92,
  functionCoveragePercent: 90,
  duplicationPercent: 1,
  securityFindings: 0,
  unusedCode: 4,
};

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

describe("renderMarkdown", () => {
  test("commence par le marqueur du commentaire et compare à develop", () => {
    const markdown = renderMarkdown(
      { metrics: passing, passed: true },
      { ...passing, lineCoveragePercent: 88.25 },
    );
    expect(markdown.startsWith(PR_COMMENT_MARKER)).toBe(true);
    expect(markdown).toContain("Quality gate OK");
    expect(markdown).toContain("| Couverture (lignes) | 88.3 % | 92.0 % | ≥ 80 % | ✅ |");
  });

  test("affiche n/a pour un rapport manquant et - sans base", () => {
    const markdown = renderMarkdown(
      { metrics: { ...passing, securityFindings: null }, passed: false },
      null,
    );
    expect(markdown).toContain("Quality gate en échec");
    expect(markdown).toContain("| Failles (Semgrep) | - | n/a | ≤ 0 | ❌ |");
    expect(markdown).toContain("Pas de référence `develop`");
  });

  test("n'affiche pas d'avertissement quand la référence existe", () => {
    expect(renderMarkdown({ metrics: passing, passed: true }, passing)).not.toContain(
      "Pas de référence",
    );
  });
});

describe("renderBadge", () => {
  test("produit un SVG avec le libellé et la valeur", () => {
    const svg = renderBadge("coverage", "92.0 %", "green");
    expect(svg).toContain("<svg");
    expect(svg).toContain("coverage: 92.0 %");
  });

  test("échappe les caractères XML", () => {
    const svg = renderBadge("a & b", "<1>", "green");
    expect(svg).toContain("a &#38; b");
    expect(svg).toContain("&#60;1&#62;");
    expect(svg).not.toContain("<1>");
  });
});

describe("main", () => {
  let dir = "";

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function writeReports(semgrepSeverities: string[]) {
    dir = await mkdtemp(join(tmpdir(), "quality-report-"));
    await Bun.write(join(dir, "coverage/lcov.info"), "LF:10\nLH:9\nFNF:2\nFNH:2\n");
    await Bun.write(
      join(dir, "jscpd/jscpd-report.json"),
      JSON.stringify({ statistics: { total: { percentage: 0.5 } } }),
    );
    await Bun.write(
      join(dir, "semgrep.json"),
      JSON.stringify({ results: semgrepSeverities.map((severity) => ({ extra: { severity } })) }),
    );
    await Bun.write(join(dir, "knip.json"), JSON.stringify({ issues: [] }));
  }

  test("écrit le rapport, le Markdown et les badges, et renvoie 0 si le gate passe", async () => {
    await writeReports([]);
    expect(await main(dir)).toBe(0);
    const report = await Bun.file(join(dir, "quality.json")).json();
    expect(report).toEqual({
      metrics: {
        lineCoveragePercent: 90,
        functionCoveragePercent: 100,
        duplicationPercent: 0.5,
        securityFindings: 0,
        unusedCode: 0,
      },
      passed: true,
    });
    expect(await Bun.file(join(dir, "quality.md")).exists()).toBe(true);
    expect(await Bun.file(join(dir, "badges/coverage.svg")).text()).toContain("90.0 %");
  });

  test("renvoie 1 si le gate échoue", async () => {
    await writeReports(["ERROR"]);
    expect(await main(dir)).toBe(1);
  });

  test("traite un rapport vide comme manquant et écrit quand même le rapport", async () => {
    await writeReports([]);
    await Bun.write(join(dir, "semgrep.json"), "");
    expect(await main(dir)).toBe(1);
    const report = await Bun.file(join(dir, "quality.json")).json();
    expect(report.metrics.securityFindings).toBeNull();
    expect(await Bun.file(join(dir, "quality.md")).text()).toContain(
      "| Failles (Semgrep) | - | n/a |",
    );
  });
});
