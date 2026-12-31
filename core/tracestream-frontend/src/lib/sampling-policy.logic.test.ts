import { describe, expect, it } from "bun:test";
import { DEFAULT_SLOW_TRACE_THRESHOLD_MS, resolveSamplingPolicy } from "./sampling-policy.logic";

describe("resolveSamplingPolicy", () => {
  it("fills the schema defaults for a missing or partial value", () => {
    expect(resolveSamplingPolicy(undefined)).toEqual({
      keepErrorTraces: true,
      slowTraceThresholdMs: DEFAULT_SLOW_TRACE_THRESHOLD_MS,
      baselineSampleRate: 0.01,
      maxRetainedTracesPerHour: null,
    });
    expect(resolveSamplingPolicy({ slowTraceThresholdMs: null }).slowTraceThresholdMs).toBeNull();
  });

  it("falls back to the defaults for an invalid value", () => {
    expect(resolveSamplingPolicy({ baselineSampleRate: 5 }).baselineSampleRate).toBe(0.01);
  });
});
