import { describe, expect, it, mock } from "bun:test";
import { defineCollectorResult } from "@checkstack/common";
import type { HealthCheckProblemKey } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { evaluateCollectorAssertionOutcomes } from "./collector-assertions";
import {
  buildHealthProblemEvidence,
  collectorEvidence,
  reportHealthCheckProblem,
  type HealthProblemHandle,
} from "./problem-reporter";
import { evaluateHealthStatus } from "./state-evaluator";

/**
 * Assertion model v2 meets the problems platform: a run's status is the
 * WORST failing rule severity (`degraded` rules make a degraded run, never an
 * unhealthy one), the check status follows the runs, and the problem's
 * severity follows the check status (degraded = warning, unhealthy =
 * critical). The evidence lists only the rules that decided the verdict.
 */

const contract = defineCollectorResult({
  schema: z.object({ statusCode: z.number(), responseTimeMs: z.number() }),
  assertable: {
    statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
    responseTimeMs: { label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" },
  },
});

const silentLogger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;

function fakeDb() {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => Promise.resolve([
      { intervalSeconds: 60, recoverySeconds: null, enabled: true, paused: false, environmentIds: null },
    ]),
  };
  return { select: () => chain } as never;
}

function fakeHandle() {
  const reports: Array<Parameters<HealthProblemHandle["report"]>[0]> = [];
  const handle: HealthProblemHandle = {
    report: mock(async (input) => {
      reports.push(input);
      return { problemId: "p1", href: "/problems/p1", state: "open" as const };
    }),
    findActive: mock(async () => null),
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

/** Run one collector's rules, then turn the outcome into problem severity. */
async function problemFor(assertions: unknown[]) {
  const evaluation = evaluateCollectorAssertionOutcomes({
    assertions,
    result: { statusCode: 200, responseTimeMs: 900 },
    contract,
  });
  const runStatus = evaluation.verdict;
  const checkStatus = evaluateHealthStatus({
    runs: [{ status: runStatus, timestamp: new Date() }],
    thresholds: {
      mode: "consecutive",
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 1 },
    },
  });
  const result = {
    metadata: {
      collectors: {
        e1: {
          _collectorId: "healthcheck-http.request",
          _assertions: evaluation.outcomes,
          _verdict: evaluation.record,
          ...(evaluation.firstFailureMessage
            ? { _assertionFailed: evaluation.firstFailureMessage }
            : {}),
        },
      },
    },
  };
  const { handle, reports } = fakeHandle();
  const key: HealthCheckProblemKey = { configurationId: "c1", systemId: "s1", environmentId: null };
  await reportHealthCheckProblem({
    db: fakeDb(),
    logger: silentLogger,
    handle,
    key,
    previousCheckStatus: "healthy",
    checkStatus,
    checkName: "API",
    systemName: "Payments",
    runStatus,
    runAt: new Date("2026-01-01T00:00:00Z"),
    result,
  });
  return { runStatus, checkStatus, reports, result };
}

describe("verdict severity -> problem severity", () => {
  it("a failing degraded rule opens a WARNING problem, not a critical one", async () => {
    const { runStatus, checkStatus, reports } = await problemFor([
      { field: "statusCode", operator: "lessThan", value: 400 },
      { field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
    ]);
    expect(runStatus).toBe("degraded");
    expect(checkStatus).toBe("degraded");
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ condition: "bad", severity: "warning" });
    expect(reports[0]?.evidence.collectors[0]?.failedAssertions).toEqual([
      expect.stringContaining("(degraded)"),
    ]);
  });

  it("a failing unhealthy rule wins over a degraded one: CRITICAL", async () => {
    const { runStatus, reports } = await problemFor([
      { field: "statusCode", operator: "equals", value: 204 },
      { field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
    ]);
    expect(runStatus).toBe("unhealthy");
    expect(reports[0]).toMatchObject({ severity: "critical" });
  });

  it("a failing member of a passing Any-of group is not evidence and opens nothing", async () => {
    const { runStatus, reports, result } = await problemFor([
      {
        kind: "group",
        mode: "any",
        rules: [
          { field: "responseTimeMs", operator: "lessThan", value: 500 },
          { field: "statusCode", operator: "equals", value: 200 },
        ],
      },
    ]);
    expect(runStatus).toBe("healthy");
    expect(reports).toHaveLength(0);
    expect(collectorEvidence({ result })[0]).toMatchObject({ ok: true, failedAssertions: [] });
    expect(
      buildHealthProblemEvidence({
        checkName: "API",
        systemName: "Payments",
        environmentName: null,
        status: "healthy",
        runStatus: "healthy",
        runAt: new Date(),
        latencyMs: undefined,
        sourceLabel: undefined,
        result,
      }).failure,
    ).toBeNull();
  });
});
