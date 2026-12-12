import { describe, expect, it } from "bun:test";
import {
  buildHeartbeatBuckets,
  formatUptime,
  heartbeatStatus,
  type HeartbeatStats,
} from "./system-heartbeat.logic";

const start = new Date("2026-12-07T12:00:00Z");
const end = new Date("2026-12-08T12:00:00Z");
const QUARTER_HOUR_S = 900;

function stats(
  buckets: Array<{ index: number; runCount: number; degraded?: number; unhealthy?: number }>,
): HeartbeatStats {
  return {
    window: { start: start.toISOString(), end: end.toISOString() },
    bucketIntervalSeconds: QUARTER_HOUR_S,
    total: { runCount: 100, uptimePct: 99.4 },
    buckets: buckets.map((bucket) => ({
      start: new Date(start.getTime() + bucket.index * QUARTER_HOUR_S * 1000).toISOString(),
      runCount: bucket.runCount,
      healthy: bucket.runCount - (bucket.degraded ?? 0) - (bucket.unhealthy ?? 0),
      degraded: bucket.degraded ?? 0,
      unhealthy: bucket.unhealthy ?? 0,
    })),
  };
}

describe("heartbeatStatus", () => {
  it("ranks a failed run over a degraded one over healthy, and no runs as no data", () => {
    expect(heartbeatStatus({ runCount: 0, degraded: 0, unhealthy: 0 })).toBe("nodata");
    expect(heartbeatStatus({ runCount: 5, degraded: 0, unhealthy: 0 })).toBe("up");
    expect(heartbeatStatus({ runCount: 5, degraded: 2, unhealthy: 0 })).toBe("degraded");
    expect(heartbeatStatus({ runCount: 5, degraded: 2, unhealthy: 1 })).toBe("down");
  });
});

describe("buildHeartbeatBuckets", () => {
  it("expands the sparse API buckets to 96 ticks, oldest first", () => {
    const buckets = buildHeartbeatBuckets({
      stats: stats([
        { index: 0, runCount: 3 },
        { index: 90, runCount: 3, degraded: 1 },
        { index: 95, runCount: 3, unhealthy: 3 },
      ]),
      start,
      end,
    });
    expect(buckets).toHaveLength(96);
    expect(buckets[0]?.status).toBe("up");
    expect(buckets[1]?.status).toBe("nodata");
    expect(buckets[90]?.status).toBe("degraded");
    expect(buckets[95]?.status).toBe("down");
    expect(buckets[95]?.label).toBe("3 runs, 3 failed");
    expect(buckets[0]?.start?.toISOString()).toBe(start.toISOString());
    expect(buckets[95]?.end?.toISOString()).toBe(end.toISOString());
  });

  it("is all no data without stats", () => {
    const buckets = buildHeartbeatBuckets({ stats: undefined, start, end });
    expect(buckets).toHaveLength(96);
    expect(buckets.every((bucket) => bucket.status === "nodata")).toBe(true);
  });

  it("marks buckets overlapping a maintenance window as maintenance", () => {
    const buckets = buildHeartbeatBuckets({
      stats: stats([{ index: 10, runCount: 3 }]),
      start,
      end,
      maintenance: [
        {
          startAt: new Date(start.getTime() + 10 * QUARTER_HOUR_S * 1000 + 60_000),
          endAt: new Date(start.getTime() + 12 * QUARTER_HOUR_S * 1000),
        },
      ],
    });
    expect(buckets[9]?.status).toBe("nodata");
    expect(buckets[10]?.status).toBe("maintenance");
    expect(buckets[11]?.status).toBe("maintenance");
    expect(buckets[12]?.status).toBe("nodata");
  });

  it("ignores buckets outside the window", () => {
    const buckets = buildHeartbeatBuckets({
      stats: stats([{ index: 200, runCount: 1, unhealthy: 1 }]),
      start,
      end,
    });
    expect(buckets.some((bucket) => bucket.status === "down")).toBe(false);
  });
});

describe("formatUptime", () => {
  it("prints one decimal, whole 100 and 0, and n/a without runs", () => {
    expect(formatUptime({ stats: stats([]) })).toBe("99.4%");
    expect(formatUptime({ stats: { total: { runCount: 4, uptimePct: 100 } } })).toBe("100%");
    expect(formatUptime({ stats: { total: { runCount: 4, uptimePct: 0 } } })).toBe("0%");
    expect(formatUptime({ stats: { total: { runCount: 0, uptimePct: 0 } } })).toBe("n/a");
    expect(formatUptime({ stats: undefined })).toBe("n/a");
  });
});
