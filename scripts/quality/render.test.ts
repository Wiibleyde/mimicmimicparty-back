import { describe, expect, test } from "bun:test";
import type { QualityMetrics } from "./gate";
import { PR_COMMENT_MARKER, renderBadge, renderMarkdown } from "./render";

const passing: QualityMetrics = {
  lineCoveragePercent: 92,
  functionCoveragePercent: 90,
  duplicationPercent: 1,
  securityFindings: 0,
  unusedCode: 4,
};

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
