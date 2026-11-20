export const QUALITY_GATE = {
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
