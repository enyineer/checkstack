import { describe, expect, it } from "bun:test";
import {
  healthcheckDeferredCounter,
  healthcheckExecutionHistogram,
  healthcheckPhaseHistogram,
} from "./metrics";

/**
 * Without a registered MeterProvider these are OTel no-op instruments: each
 * accessor must memoize (one lookup per metric) and recording must never throw.
 */
describe("health-check metrics", () => {
  it("memoizes each instrument", () => {
    expect(healthcheckExecutionHistogram()).toBe(
      healthcheckExecutionHistogram(),
    );
    expect(healthcheckPhaseHistogram()).toBe(healthcheckPhaseHistogram());
    expect(healthcheckDeferredCounter()).toBe(healthcheckDeferredCounter());
  });

  it("records without throwing when no provider is registered", () => {
    expect(() => {
      healthcheckExecutionHistogram().record(123, { status: "healthy" });
      healthcheckPhaseHistogram().record(45, { phase: "connect" });
      healthcheckDeferredCounter().add(1, { reason: "lane_full" });
    }).not.toThrow();
  });
});
