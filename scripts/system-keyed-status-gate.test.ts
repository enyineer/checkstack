/**
 * Guard: health status reads (`getBulkSystemHealthStatus`,
 * `getBulkSystemHealthMatrix`, ...) are keyed by SYSTEM (`parentRecord` on
 * `catalog.system`), so a team-scoped user with a grant on some systems may
 * read their statuses without any global rule. Gating such a read on the
 * global rule alone (`accessApi.useAccess(healthCheckAccess.status)`) hid every
 * status from team users: the Health checks list showed "No data" and 0
 * systems, the catalog badges and dependency panels showed no health. Gate on
 * the procedure instead (`useProcedureAccess(HealthCheckApi.contract.x)` or
 * `x.useGatedQuery(...)`), which covers the team path.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const GLOBAL_STATUS_GATE = /useAccess\(\s*healthCheckAccess\.status\s*[,)]/;

/** Lines of `source` that gate on the global health status rule alone. */
function globalStatusGates({ source }: { source: string }): string[] {
  // Normalise whitespace so a call split over lines still matches.
  const flat = source.replaceAll(/\s+/g, " ");
  return GLOBAL_STATUS_GATE.test(flat) ? [flat.match(GLOBAL_STATUS_GATE)?.[0] ?? ""] : [];
}

describe("system-keyed health status reads are gated by the procedure", () => {
  it("no frontend gates a status read on the global rule alone", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*-frontend/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !file.includes(".test."))
      .flatMap((file) =>
        globalStatusGates({ source: readFileSync(path.join(ROOT, file), "utf8") }).map(
          (match) => `${file}: ${match}`,
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern, also split over lines", () => {
    expect(globalStatusGates({ source: "accessApi.useAccess(\n  healthCheckAccess.status,\n);" })).toHaveLength(1);
    expect(globalStatusGates({ source: "accessApi.useAccess(healthCheckAccess.status)" })).toHaveLength(1);
    expect(
      globalStatusGates({
        source: "accessApi.useProcedureAccess(HealthCheckApi.contract.getBulkSystemHealthStatus)",
      }),
    ).toEqual([]);
    expect(globalStatusGates({ source: "readAccess: healthCheckAccess.status," })).toEqual([]);
  });
});
