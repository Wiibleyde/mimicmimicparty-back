import { evaluateGate, QUALITY_GATE, type QualityMetrics, type QualityReport } from "./gate";

export const PR_COMMENT_MARKER = "<!-- quality-report -->";

const ROWS: { metric: keyof QualityMetrics; label: string; unit: "%" | ""; threshold: string }[] = [
  {
    metric: "lineCoveragePercent",
    label: "Couverture (lignes)",
    unit: "%",
    threshold: `≥ ${QUALITY_GATE.minLineCoveragePercent} %`,
  },
  { metric: "functionCoveragePercent", label: "Couverture (fonctions)", unit: "%", threshold: "-" },
  {
    metric: "duplicationPercent",
    label: "Duplication",
    unit: "%",
    threshold: `≤ ${QUALITY_GATE.maxDuplicationPercent} %`,
  },
  {
    metric: "securityFindings",
    label: "Failles (Semgrep)",
    unit: "",
    threshold: `≤ ${QUALITY_GATE.maxSecurityFindings}`,
  },
  { metric: "unusedCode", label: "Code mort (knip)", unit: "", threshold: "-" },
];

function formatValue(value: number | null, unit: "%" | ""): string {
  if (value === null) return "n/a";
  return unit === "%" ? `${value.toFixed(1)} %` : String(value);
}

export function renderMarkdown(report: QualityReport, base: QualityMetrics | null): string {
  const conditions = evaluateGate(report.metrics);
  const status = report.passed ? "✅ Quality gate OK" : "❌ Quality gate en échec";
  const lines = [
    PR_COMMENT_MARKER,
    `## Qualité du code : ${status}`,
    "",
    "| Métrique | develop | Cette branche | Seuil | |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const { metric, label, unit, threshold } of ROWS) {
    const condition = conditions.find((c) => c.metric === metric);
    const icon = condition ? (condition.passed ? "✅" : "❌") : "";
    const baseValue = base ? formatValue(base[metric], unit) : "-";
    lines.push(
      `| ${label} | ${baseValue} | ${formatValue(report.metrics[metric], unit)} | ${threshold} | ${icon} |`,
    );
  }
  if (!base)
    lines.push(
      "",
      "_Pas de référence `develop` : première exécution sur `develop`, ou branche `quality-badges` inaccessible (voir les logs du job)._",
    );
  lines.push(
    "",
    "Rapports détaillés (couverture, duplication, Semgrep, knip) : artefact `quality` du run.",
  );
  return `${lines.join("\n")}\n`;
}

const BADGE_COLORS = { green: "#2ea043", red: "#cf222e", grey: "#6e7781" };

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function renderBadge(label: string, message: string, color: keyof typeof BADGE_COLORS) {
  const charWidth = 7;
  const labelWidth = label.length * charWidth + 10;
  const messageWidth = message.length * charWidth + 10;
  const width = labelWidth + messageWidth;
  const text = { label: escapeXml(label), message: escapeXml(message) };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${text.label}: ${text.message}">
<title>${text.label}: ${text.message}</title>
<rect width="${labelWidth}" height="20" fill="#555"/>
<rect x="${labelWidth}" width="${messageWidth}" height="20" fill="${BADGE_COLORS[color]}"/>
<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">
<text x="${labelWidth / 2}" y="14">${text.label}</text>
<text x="${labelWidth + messageWidth / 2}" y="14">${text.message}</text>
</g>
</svg>
`;
}

export function renderBadges(report: QualityReport): Record<string, string> {
  const conditions = evaluateGate(report.metrics);
  const colorOf = (metric: keyof QualityMetrics) =>
    report.metrics[metric] === null
      ? "grey"
      : conditions.find((c) => c.metric === metric)?.passed
        ? "green"
        : "red";
  return {
    "quality-gate.svg": renderBadge(
      "quality gate",
      report.passed ? "passed" : "failed",
      report.passed ? "green" : "red",
    ),
    "coverage.svg": renderBadge(
      "coverage",
      formatValue(report.metrics.lineCoveragePercent, "%"),
      colorOf("lineCoveragePercent"),
    ),
    "duplication.svg": renderBadge(
      "duplication",
      formatValue(report.metrics.duplicationPercent, "%"),
      colorOf("duplicationPercent"),
    ),
  };
}
