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
