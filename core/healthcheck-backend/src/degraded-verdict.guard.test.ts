import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { healthProblemSeverity } from "@checkstack/healthcheck-common";
import { severityImportance } from "@checkstack/problems-common";
import { evaluateHealthStatus } from "./state-evaluator";
import { rollupOverallStatus } from "@checkstack/status-page-common";
import { resolvePublicSystemStatus } from "./status-page/rollup";

/**
 * Guard: `degraded` is its own verdict everywhere a check status travels. A
 * run whose only failed rules are `degraded` must read as degraded (a
 * warning), never be collapsed into unhealthy (or into healthy) on the way to
 * system health, the status page, problems or notifications.
 */

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

describe("degraded verdict is never collapsed", () => {
  it("repeated degraded runs make a check degraded, never unhealthy", () => {
    const runs = Array.from({ length: 20 }, (_, index) => ({
      status: "degraded" as const,
      timestamp: at(20 - index),
    }));
    expect(evaluateHealthStatus({ runs })).toBe("degraded");
    expect(
      evaluateHealthStatus({
        runs,
        thresholds: {
          mode: "window",
          windowSize: 10,
          degraded: { minFailureCount: 2 },
          unhealthy: { minFailureCount: 3 },
        },
      }),
    ).toBe("degraded");
  });

  it("a degraded problem is a warning, an unhealthy one critical", () => {
    expect(healthProblemSeverity({ status: "degraded" })).toBe("warning");
    expect(healthProblemSeverity({ status: "unhealthy" })).toBe("critical");
    expect(
      severityImportance({ severity: healthProblemSeverity({ status: "degraded" }) }),
    ).toBe("warning");
  });

  it("the status page shows degraded as degraded, not as an outage", () => {
    const status = (health: "up" | "degraded" | "down") =>
      resolvePublicSystemStatus({ health, issues: [], issuesComplete: true });
    expect(status("degraded")).toBe("degraded");
    expect(rollupOverallStatus([status("up"), status("degraded")])).toBe("degraded");
    expect(status("down")).toBe("major_outage");
  });

  it("no source maps a non-healthy status straight to unhealthy", () => {
    // Collapsing patterns: `x !== "healthy" ? "unhealthy"` and
    // `x === "healthy" ? "healthy" : "unhealthy"` drop degraded on the floor.
    const collapse =
      /!==\s*"healthy"\s*\?\s*"unhealthy"|===\s*"healthy"\s*\?\s*"healthy"\s*:\s*"unhealthy"/;
    const root = join(import.meta.dir);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
          if (collapse.test(readFileSync(path, "utf8"))) {
            offenders.push(relative(root, path));
          }
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
