import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "./quality-report";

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
