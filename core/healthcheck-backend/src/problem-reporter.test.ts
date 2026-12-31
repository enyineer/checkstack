import { describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HealthCheckProblemEvidenceSchema,
  type HealthCheckProblemKey,
} from "@checkstack/healthcheck-common";
import {
  buildHealthProblemEvidence,
  collectorEvidence,
  healthProblemAlreadyOngoing,
  planHealthProblemReport,
  reportHealthCheckProblem,
  type HealthProblemHandle,
} from "./problem-reporter";

const silentLogger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;

/** A db whose assignment lookup returns `rows`. */
function fakeDb(
  rows: Array<{
    intervalSeconds: number;
    recoverySeconds: number | null;
    enabled?: boolean;
    paused?: boolean;
    environmentIds?: string[] | null;
    includeLocal?: boolean;
    satelliteIds?: string[] | null;
    satelliteEnvironmentIds?: Record<string, string[] | null> | null;
  }>,
) {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () =>
      Promise.resolve(
        rows.map((row) => ({
          enabled: true,
          paused: false,
          environmentIds: null,
          includeLocal: true,
          satelliteIds: null,
          satelliteEnvironmentIds: null,
          ...row,
        })),
      ),
  };
  return { select: () => chain } as never;
}

function fakeHandle({ active = false }: { active?: boolean } = {}) {
  const reports: Array<Parameters<HealthProblemHandle["report"]>[0]> = [];
  const handle: HealthProblemHandle = {
    report: mock(async (input) => {
      reports.push(input);
      return { problemId: "p1", href: "/problems/p1", state: "open" as const };
    }),
    findActive: mock(async () =>
      active ? ({ id: "p1" } as Awaited<ReturnType<HealthProblemHandle["findActive"]>>) : null,
    ),
    findActiveMany: mock(async () => new Map()),
    findActiveEvidence: async () => null,
    correctWording: async () => 0,
    dedupeKeyOf: () => "k",
    listActiveKeys: async () => [],
    closeActive: async () => false,
    deleteForSubject: mock(async () => 0),
  };
  return { handle, reports };
}

const baseRun = {
  checkName: "API",
  systemName: "Payments",
  runAt: new Date("2026-01-01T00:00:00Z"),
  runStatus: "unhealthy" as const,
};

describe("planHealthProblemReport", () => {
  it("reports bad for every non-healthy check status", () => {
    expect(planHealthProblemReport({ previous: "healthy", next: "degraded" })).toBe("bad");
    expect(planHealthProblemReport({ previous: "unhealthy", next: "unhealthy" })).toBe("bad");
    expect(planHealthProblemReport({ previous: undefined, next: "unhealthy" })).toBe("bad");
  });

  it("clears when the check just became healthy", () => {
    expect(planHealthProblemReport({ previous: "degraded", next: "healthy" })).toBe("clear");
    expect(planHealthProblemReport({ previous: "unhealthy", next: "healthy" })).toBe("clear");
  });

  it("only clears an already healthy check when a problem is still active", () => {
    expect(planHealthProblemReport({ previous: "healthy", next: "healthy" })).toBe("clear-if-active");
    expect(planHealthProblemReport({ previous: "unknown", next: "healthy" })).toBe("clear-if-active");
  });
});

describe("healthProblemAlreadyOngoing", () => {
  it("is true for a failing run of a check that was already failing (a problem it opens predates tracking)", () => {
    expect(healthProblemAlreadyOngoing({ previous: "unhealthy", next: "unhealthy" })).toBe(true);
    expect(healthProblemAlreadyOngoing({ previous: "degraded", next: "unhealthy" })).toBe(true);
  });

  it("is false when the failure starts with this run, or the run passed", () => {
    expect(healthProblemAlreadyOngoing({ previous: "healthy", next: "unhealthy" })).toBe(false);
    expect(healthProblemAlreadyOngoing({ previous: undefined, next: "degraded" })).toBe(false);
    expect(healthProblemAlreadyOngoing({ previous: "unknown", next: "unhealthy" })).toBe(false);
    expect(healthProblemAlreadyOngoing({ previous: "unhealthy", next: "healthy" })).toBe(false);
  });
});

describe("problem evidence", () => {
  const result = {
    status: "unhealthy",
    message: "Check failed",
    metadata: {
      collectors: {
        "entry-1": {
          _collectorId: "healthcheck-http.request",
          _assertionFailed: "statusCode equals 200",
          _assertions: [
            { key: "k1", field: "statusCode", operator: "equals", value: "200", passed: false, actual: "503" },
            { key: "k2", field: "latencyMs", operator: "lessThan", value: "500", passed: true },
          ],
          statusCode: 503,
          body: "secret-free but large raw payload",
        },
        "entry-2": { _collectorId: "healthcheck-dns.lookup", _collectorError: "ENOTFOUND db.internal" },
        "entry-3": { _collectorId: "healthcheck-tls.cert", daysRemaining: 40 },
      },
    },
  };

  it("keeps one line per failed assertion and transport error, never raw payloads", () => {
    const collectors = collectorEvidence({ result });
    expect(collectors).toEqual([
      {
        id: "entry-1",
        collectorId: "healthcheck-http.request",
        ok: false,
        error: null,
        failedAssertions: ["Status code 503, expected 200"],
      },
      {
        id: "entry-2",
        collectorId: "healthcheck-dns.lookup",
        ok: false,
        error: "ENOTFOUND db.internal",
        failedAssertions: [],
      },
      { id: "entry-3", collectorId: "healthcheck-tls.cert", ok: true, error: null, failedAssertions: [] },
    ]);
    expect(JSON.stringify(collectors)).not.toContain("raw payload");
  });

  it("falls back to the stored first-failure line when outcomes are missing", () => {
    const collectors = collectorEvidence({
      result: { metadata: { collectors: { e: { _collectorId: "x.y", _assertionFailed: "rowCount greaterThan 0" } } } },
    });
    expect(collectors[0]!.failedAssertions).toEqual(["Row count: expected greater than 0"]);
  });

  it("builds evidence the kind's schema accepts, even for very long text", () => {
    const evidence = buildHealthProblemEvidence({
      ...baseRun,
      environmentName: "prod",
      status: "unhealthy",
      latencyMs: 120,
      sourceLabel: "Local",
      result: {
        metadata: {
          collectors: { e: { _collectorId: "x.y", _collectorError: "x".repeat(5000) } },
        },
      },
    });
    expect(HealthCheckProblemEvidenceSchema.safeParse(evidence).success).toBe(true);
    expect(evidence.failure!.length).toBeLessThanOrEqual(200);
  });

  it("has no failure line for a healthy run", () => {
    const evidence = buildHealthProblemEvidence({
      ...baseRun,
      runStatus: "healthy",
      environmentName: null,
      status: "healthy",
      latencyMs: undefined,
      sourceLabel: undefined,
      result,
    });
    expect(evidence.failure).toBeNull();
  });
});

describe("reportHealthCheckProblem", () => {
  const key: HealthCheckProblemKey = { configurationId: "c1", systemId: "s1", environmentId: "prod" };

  it("reports bad with the assignment's custom recovery time and the check's severity", async () => {
    const { handle, reports } = fakeHandle();
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: 900 }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "unhealthy",
      environmentName: "Production",
      ...baseRun,
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      key,
      condition: "bad",
      severity: "critical",
      recoveryMs: 900_000,
      title: "API failing on Payments (Production)",
    });
  });

  it("uses Automatic (about two runs) when no custom recovery time is set", async () => {
    const { handle, reports } = fakeHandle();
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 300, recoverySeconds: null }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "degraded",
      environmentName: "prod",
      ...baseRun,
    });
    expect(reports[0]).toMatchObject({ severity: "warning", recoveryMs: 600_000 });
  });

  it("marks the report alreadyOngoing when the check was already failing before this run", async () => {
    const { handle, reports } = fakeHandle();
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "unhealthy",
      checkStatus: "unhealthy",
      environmentName: "prod",
      ...baseRun,
    });
    expect(reports[0]).toMatchObject({ condition: "bad", alreadyOngoing: true });
  });

  it("sends the story of the failing run with a bad report, and none with a clear", async () => {
    const { handle, reports } = fakeHandle();
    const registry = {
      getCollector: () => undefined,
    };
    const failingRun = {
      status: "unhealthy",
      metadata: { collectors: { http: { _collectorId: "healthcheck-http.request", _collectorError: "connection refused" } } },
    };
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null, collectors: [{ id: "http", collectorId: "healthcheck-http.request", config: {}, assertions: [] }] } as never]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "unhealthy",
      ...baseRun,
      result: failingRun,
      collectorRegistry: registry,
      runId: "run-9",
    });
    expect(reports[0]?.story?.headline.default).toBe("{check} is down: {reason}");
    expect(reports[0]?.story?.links.map((link) => link.role)).toEqual(["subject", "primary", "related", "related"]);
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "unhealthy",
      checkStatus: "healthy",
      ...baseRun,
      runStatus: "healthy",
      collectorRegistry: registry,
    });
    expect(reports[1]?.condition).toBe("clear");
    expect(reports[1]?.story).toBeUndefined();
  });

  it("does not mark a failure that starts with this run", async () => {
    const { handle, reports } = fakeHandle();
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "unhealthy",
      environmentName: "prod",
      ...baseRun,
    });
    expect(reports[0]?.alreadyOngoing).toBeUndefined();
  });

  it("does not touch the problems store for a check that stayed healthy with nothing open", async () => {
    const { handle, reports } = fakeHandle({ active: false });
    await reportHealthCheckProblem({
      db: fakeDb([]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "healthy",
      environmentName: "prod",
      ...baseRun,
      runStatus: "healthy",
    });
    expect(handle.findActive).toHaveBeenCalledTimes(1);
    expect(reports).toHaveLength(0);
  });

  it("clears a problem left open by a lost report (self-healing)", async () => {
    const { handle, reports } = fakeHandle({ active: true });
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]),
      logger: silentLogger,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "healthy",
      environmentName: "prod",
      ...baseRun,
      runStatus: "healthy",
    });
    expect(reports.map((r) => r.condition)).toEqual(["clear"]);
  });

  it("never fails the run when the problems store throws", async () => {
    const handle: HealthProblemHandle = {
      report: async () => {
        throw new Error("db down");
      },
      findActive: async () => null,
      findActiveMany: async () => new Map(),
      findActiveEvidence: async () => null,
      correctWording: async () => 0,
      dedupeKeyOf: () => "k",
      listActiveKeys: async () => [],
      closeActive: async () => false,
      deleteForSubject: async () => 0,
    };
    const warn = mock(() => {});
    await reportHealthCheckProblem({
      db: fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]),
      logger: { ...(silentLogger as object), warn } as never,
      handle,
      key,
      previousCheckStatus: "healthy",
      checkStatus: "unhealthy",
      environmentName: "prod",
      ...baseRun,
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("a run that arrives after its check stopped there", () => {
  const settings = { intervalSeconds: 60, recoverySeconds: null };
  const reportsFor = async (
    row: Parameters<typeof fakeDb>[0][number],
    environmentId: string | null = "prod",
  ) => {
    const { handle, reports } = fakeHandle();
    await reportHealthCheckProblem({
      db: fakeDb([row]),
      logger: silentLogger,
      handle,
      key: { configurationId: "c1", systemId: "s1", environmentId },
      previousCheckStatus: "healthy",
      checkStatus: "unhealthy",
      ...(environmentId ? { environmentName: environmentId } : {}),
      ...baseRun,
    });
    return reports.length;
  };

  it("opens no problem for a paused, turned off or deselected slice", async () => {
    expect(await reportsFor({ ...settings, paused: true })).toBe(0);
    expect(await reportsFor({ ...settings, enabled: false })).toBe(0);
    expect(await reportsFor({ ...settings, environmentIds: ["staging"] })).toBe(0);
    expect(await reportsFor({ ...settings, environmentIds: [] })).toBe(0);
  });

  it("opens one for a slice that still runs", async () => {
    expect(await reportsFor(settings)).toBe(1);
    expect(await reportsFor({ ...settings, environmentIds: ["prod"] })).toBe(1);
    expect(await reportsFor({ ...settings, environmentIds: [] }, null)).toBe(1);
  });

  it("goes by the environments of the locations that run the check", async () => {
    const narrowed = {
      ...settings,
      includeLocal: false,
      satelliteIds: ["sat-1"],
      satelliteEnvironmentIds: { "sat-1": ["prod"], "sat-old": [] },
    };
    expect(await reportsFor(narrowed, "prod")).toBe(1);
    expect(await reportsFor(narrowed, "staging")).toBe(0);
    expect(await reportsFor(narrowed, null)).toBe(0);
    expect(await reportsFor({ ...narrowed, includeLocal: true }, "staging")).toBe(1);

    const envLess = { ...narrowed, satelliteEnvironmentIds: { "sat-1": [] } };
    expect(await reportsFor(envLess, null)).toBe(1);
    expect(await reportsFor({ ...envLess, environmentIds: ["prod"] }, null)).toBe(1);
    expect(await reportsFor(envLess, "prod")).toBe(0);
  });
});

describe("guard: a fanned-out system's failure is a problem of its environment, never of the rollup", () => {
  it("prod failing and staging healthy produce only (S, prod)", async () => {
    const { handle, reports } = fakeHandle();
    const db = fakeDb([{ intervalSeconds: 60, recoverySeconds: null }]);
    for (const [environmentId, checkStatus] of [
      ["prod", "unhealthy"],
      ["staging", "healthy"],
    ] as const) {
      await reportHealthCheckProblem({
        db,
        logger: silentLogger,
        handle,
        key: { configurationId: "c1", systemId: "S", environmentId },
        previousCheckStatus: "healthy",
        checkStatus,
        environmentName: environmentId,
        ...baseRun,
      });
    }
    expect(reports.map((r) => r.key)).toEqual([
      { configurationId: "c1", systemId: "S", environmentId: "prod" },
    ]);
  });

  it("every report site in the executor keys the problem on a run slice, and the rollup never reports", () => {
    const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");
    const executor = read("queue-executor.ts");
    const calls = executor.split("reportHealthCheckProblem({").slice(1);
    // persistRunAndReact is the one path of every run, whatever its outcome.
    expect(calls).toHaveLength(1);
    for (const call of calls) {
      const keyBlock = call.slice(call.indexOf("key:"), call.indexOf("previousCheckStatus"));
      expect(keyBlock).not.toMatch(/environmentId:\s*null/);
      expect(keyBlock).toMatch(/environmentId/);
    }
    // The rollup recompute and the debounced rollup consumer only derive the
    // worst-wins view; they must never open a problem of their own.
    const rollupStart = executor.indexOf("export async function recomputeSystemRollupHealth");
    const rollupEnd = executor.indexOf("\n}\n", rollupStart);
    expect(executor.slice(rollupStart, rollupEnd)).not.toContain("reportHealthCheckProblem");
    expect(read("rollup-consumer.ts")).not.toContain("reportHealthCheckProblem");
  });
});
