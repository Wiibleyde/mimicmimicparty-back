import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { logger } from "../src/lib/logger";
import { evaluateGate, type QualityMetrics, type QualityReport } from "./quality/gate";
import { parseJscpd, parseKnip, parseLcov, parseSemgrep } from "./quality/parsers";
import { renderBadges, renderMarkdown } from "./quality/render";

const REPORTS_DIR = "reports";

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
