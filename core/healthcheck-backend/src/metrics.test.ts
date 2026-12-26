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
      healthcheckExecutionHistogram().record({ value: 123, attributes: { status: "healthy" } });
      healthcheckPhaseHistogram().record({ value: 45, attributes: { phase: "connect" } });
      healthcheckDeferredCounter().add({ value: 1, attributes: { reason: "lane_full" } });
    }).not.toThrow();
  });
});
