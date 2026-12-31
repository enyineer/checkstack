import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a PUSH strategy (`capabilities.execution: "push"`) is never probed,
 * scheduled or put on a satellite. Each place that would otherwise do one of
 * those must consult the strategy's declared execution mode, so a new code
 * path cannot silently start probing push checks:
 *
 *  - the only caller of `scheduleHealthCheck` (a recurring probe job) is the
 *    schedule reconciler, and it filters push strategies out;
 *  - the executor returns before building a client for a push strategy;
 *  - every write of a satellite assignment (associate, create-and-assign,
 *    check defaults, a strategy change) goes through `assertNoSatellitesForPush`.
 */

const SRC = import.meta.dir;

async function sourceFiles(): Promise<Array<{ file: string; source: string }>> {
  const files: Array<{ file: string; source: string }> = [];
  for await (const file of new Glob("**/*.ts").scan(SRC)) {
    if (/\.(test|it\.test)\.ts$|\.d\.ts$/.test(file)) continue;
    files.push({ file, source: readFileSync(join(SRC, file), "utf8") });
  }
  return files;
}

const read = (file: string) => readFileSync(join(SRC, file), "utf8");

describe("push strategies are never probed", () => {
  test("only the schedule reconciler schedules recurring probe jobs, and it skips push checks", async () => {
    const callers = (await sourceFiles())
      .filter(({ file, source }) => file !== "queue-executor.ts" && /\bscheduleHealthCheck\(/.test(source))
      .map(({ file }) => file);
    expect(callers).toEqual(["schedule-reconciler.ts"]);
    expect(read("schedule-reconciler.ts")).toContain("isPushStrategy");
  });

  test("the executor returns before building a client for a push strategy", () => {
    const executor = read("queue-executor.ts");
    const skip = executor.indexOf("isPushStrategy({ strategy: registry.getStrategy(configRow.strategyId) })");
    const run = executor.indexOf("runHealthCheckCollection({");
    expect(skip).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(skip);
  });

  test("every satellite-assignment write path refuses a push check", () => {
    const service = read("service.ts");
    // associateSystem, createAndAssign, createConfiguration defaults,
    // updateConfiguration defaults and the strategy change.
    expect(service.match(/assertNoSatellitesForPush\(/g)?.length).toBeGreaterThanOrEqual(5);
  });

  test("Test now never probes a push check or sends it to a satellite", () => {
    const testNow = read("test-now.ts");
    expect(testNow).toContain("isPushStrategy({ strategy })");
    expect(testNow).toContain("PUSH_SATELLITE_MESSAGE");
  });
});
