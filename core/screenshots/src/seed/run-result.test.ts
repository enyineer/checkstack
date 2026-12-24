import { describe, expect, it } from "bun:test";
import { explainRun, REASON_NOT_SAVED } from "@checkstack/healthcheck-common";
import { SYSTEMS } from "../scenario.ts";
import { buildRunResult, possibleStatus, type RunShape } from "./run-result.ts";

const shapes: RunShape[] = SYSTEMS.flatMap((system) =>
  system.checks.map((check) => ({
    strategyId: check.strategyId,
    config: check.config,
    ...(check.collectors?.[0]
      ? {
          request: {
            entryId: "request",
            collectorId: check.collectors[0].collectorId,
            latencyLimitMs: 300,
          },
        }
      : {}),
  })),
);

/** The demo's failed runs said only "Failed": every one must name its reason (BC-65). */
describe("demo runs", () => {
  for (const status of ["degraded", "unhealthy"] as const) {
    it(`a ${status} run of every demo check explains itself`, () => {
      for (const shape of shapes) {
        const run = buildRunResult({
          shape,
          sample: { status: possibleStatus({ status, shape }), latencyMs: 420 },
        });
        const { headline } = explainRun({ run });
        expect(headline).toBeDefined();
        expect(headline).not.toBe(REASON_NOT_SAVED);
      }
    });
  }

  it("a passing run has nothing to explain", () => {
    for (const shape of shapes) {
      const run = buildRunResult({ shape, sample: { status: "healthy", latencyMs: 420 } });
      expect(explainRun({ run }).headline).toBeUndefined();
    }
  });
});
