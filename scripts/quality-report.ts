import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { logger } from "../src/lib/logger";

const QUALITY_GATE = {
  minLineCoveragePercent: 80,
  maxDuplicationPercent: 3,
  maxSecurityFindings: 0,
};

export type QualityMetrics = {
  lineCoveragePercent: number | null;
  functionCoveragePercent: number | null;
  duplicationPercent: number | null;
  securityFindings: number | null;
  unusedCode: number | null;
};

export type GateCondition = {
  metric: keyof QualityMetrics;
  passed: boolean;
};

export type QualityReport = {
  metrics: QualityMetrics;
  passed: boolean;
};

const REPORTS_DIR = "reports";

export const PR_COMMENT_MARKER = "<!-- quality-report -->";

const BLOCKING_SEMGREP_SEVERITIES = new Set(["ERROR", "WARNING"]);

function percent(hit: number, found: number): number | null {
  return found === 0 ? null : (hit / found) * 100;
}

export function parseLcov(lcov: string) {
  const totals = { LF: 0, LH: 0, FNF: 0, FNH: 0 };
  for (const line of lcov.split("\n")) {
    const [key, value] = line.split(":");
    if (key && key in totals) totals[key as keyof typeof totals] += Number(value);
  }
  return {
    lineCoveragePercent: percent(totals.LH, totals.LF),
    functionCoveragePercent: percent(totals.FNH, totals.FNF),
  };
}

export function parseJscpd(report: { statistics: { total: { percentage: number } } }) {
  return report.statistics.total.percentage;
}

export function parseSemgrep(report: { results: { extra: { severity: string } }[] }) {
  return report.results.filter((result) => BLOCKING_SEMGREP_SEVERITIES.has(result.extra.severity))
    .length;
}

export function parseKnip(report: { issues: Record<string, unknown>[] }) {
  return report.issues.reduce(
    (total, issue) =>
      total +
      Object.values(issue).reduce<number>(
        (count, value) => count + (Array.isArray(value) ? value.length : 0),
        0,
      ),
    0,
  );
}

export function evaluateGate(metrics: QualityMetrics): GateCondition[] {
  const { lineCoveragePercent, duplicationPercent, securityFindings } = metrics;
  return [
    {
      metric: "lineCoveragePercent",
      passed:
        lineCoveragePercent !== null && lineCoveragePercent >= QUALITY_GATE.minLineCoveragePercent,
    },
    {
      metric: "duplicationPercent",
      passed:
        duplicationPercent !== null && duplicationPercent <= QUALITY_GATE.maxDuplicationPercent,
    },
    {
      metric: "securityFindings",
      passed: securityFindings !== null && securityFindings <= QUALITY_GATE.maxSecurityFindings,
    },
  ];
}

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

async function readReport<T>(path: string, parse: (content: string) => T): Promise<T | null> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    logger.warn({ path }, "Quality report missing");
    return null;
  }
  try {
    return parse(await file.text());
  } catch (err) {
    logger.warn({ err, path }, "Quality report unreadable");
    return null;
  }
}

async function collectMetrics(dir: string): Promise<QualityMetrics> {
  const coverage = await readReport(join(dir, "coverage/lcov.info"), parseLcov);
  return {
    lineCoveragePercent: coverage?.lineCoveragePercent ?? null,
    functionCoveragePercent: coverage?.functionCoveragePercent ?? null,
    duplicationPercent: await readReport(join(dir, "jscpd/jscpd-report.json"), (content) =>
      parseJscpd(JSON.parse(content)),
    ),
    securityFindings: await readReport(join(dir, "semgrep.json"), (content) =>
      parseSemgrep(JSON.parse(content)),
    ),
    unusedCode: await readReport(join(dir, "knip.json"), (content) =>
      parseKnip(JSON.parse(content)),
    ),
  };
}

export async function main(dir = REPORTS_DIR): Promise<number> {
  const metrics = await collectMetrics(dir);
  const report: QualityReport = {
    metrics,
    passed: evaluateGate(metrics).every((condition) => condition.passed),
  };
  const base = await readReport(
    join(dir, "base/quality.json"),
    (content) => (JSON.parse(content) as QualityReport).metrics,
  );

  await Bun.write(join(dir, "quality.json"), `${JSON.stringify(report, null, 2)}\n`);
  await Bun.write(join(dir, "quality.md"), renderMarkdown(report, base));
  await mkdir(join(dir, "badges"), { recursive: true });
  for (const [name, svg] of Object.entries(renderBadges(report)))
    await Bun.write(join(dir, "badges", name), svg);

  logger.info({ ...metrics, passed: report.passed }, "Quality report generated");
  return report.passed ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = await main();
}
