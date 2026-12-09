import { describe, it, expect } from "bun:test";
import type { HealthCheckRunResult } from "@checkstack/healthcheck-common";
import {
  SatelliteRunResultSchema,
  type SatelliteRunResult,
} from "@checkstack/satellite-common";

/**
 * satellite-common (platform) owns its OWN wire schema for a reported check
 * result so it never imports the health-check package. This test is the drift
 * guard: the two shapes must stay mutually assignable (compile time, both
 * directions) and a fully-populated canonical result must round-trip through the
 * wire schema unchanged (runtime).
 */
describe("satellite wire result parity with HealthCheckRunResult", () => {
  it("is assignable in both directions", () => {
    const fromCanonical = (r: HealthCheckRunResult): SatelliteRunResult => r;
    const toCanonical = (r: SatelliteRunResult): HealthCheckRunResult => r;
    expect(typeof fromCanonical).toBe("function");
    expect(typeof toCanonical).toBe("function");
  });

  it("round-trips a fully-populated canonical result unchanged", () => {
    const full: HealthCheckRunResult = {
      status: "degraded",
      latencyMs: 120,
      message: "slow",
      metadata: {
        connected: true,
        connectionTimeMs: 12,
        timings: {
          dnsMs: 1,
          connectMs: 2,
          tlsMs: 3,
          waitMs: 4,
          transferMs: 5,
          processingMs: 6,
        },
        collectors: { http: { statusCode: 200 } },
        error: "none",
      },
    };
    expect(SatelliteRunResultSchema.parse(full)).toEqual(full);
  });
});
