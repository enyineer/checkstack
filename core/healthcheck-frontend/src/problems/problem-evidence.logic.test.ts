import { describe, expect, it } from "bun:test";
import {
  healthCheckProblem,
  type HealthCheckProblemEvidence,
} from "@checkstack/healthcheck-common";
import {
  evidenceCollectorRows,
  evidenceSubject,
} from "./problem-evidence.logic";

const evidence: HealthCheckProblemEvidence = {
  checkName: "API",
  systemName: "Payments",
  environmentName: "prod",
  status: "unhealthy",
  runStatus: "unhealthy",
  runAt: "2026-01-01T00:00:00.000Z",
  latencyMs: 120,
  sourceLabel: "Local",
  failure: "Assertion failed",
  collectors: [
    { id: "a", collectorId: "x.tls", ok: true, error: null, failedAssertions: [] },
    {
      id: "b",
      collectorId: "x.http",
      ok: false,
      error: "timeout",
      failedAssertions: ["statusCode equals 200, got 503"],
    },
  ],
};

describe("health-check problem evidence", () => {
  it("is valid evidence of the kind", () => {
    expect(healthCheckProblem.evidence.safeValidate(evidence).success).toBe(true);
  });

  it("lists failing collectors first with their error and failed assertions", () => {
    expect(evidenceCollectorRows({ evidence })).toEqual([
      {
        id: "b",
        collectorId: "x.http",
        ok: false,
        lines: ["timeout", "statusCode equals 200, got 503"],
      },
      { id: "a", collectorId: "x.tls", ok: true, lines: [] },
    ]);
  });

  it("names the subject with or without an environment", () => {
    expect(evidenceSubject({ evidence })).toBe("API on Payments (prod)");
    expect(evidenceSubject({ evidence: { ...evidence, environmentName: null } })).toBe(
      "API on Payments",
    );
  });
});
