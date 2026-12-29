import { describe, test, expect } from "bun:test";
import { runStatsBuckets, summarizeRunStats, type RunStatsPart } from "./run-stats.logic";

const startDate = new Date("2026-06-10T00:00:00.000Z");
const endDate = new Date("2026-06-10T04:00:00.000Z"); // 4h window
const window = { startDate, endDate, maxBuckets: 4 };

function part(overrides: Partial<RunStatsPart>): RunStatsPart {
  return {
    bucket: null,
    runCount: 0,
    healthy: 0,
    degraded: 0,
    unhealthy: 0,
    latencySumMs: 0,
    latencyCount: 0,
    minLatencyMs: null,
    maxLatencyMs: null,
    firstRunAt: startDate,
    ...overrides,
  };
}

describe("runStatsBuckets", () => {
  test("splits the window into equal buckets of at least a second", () => {
    expect(runStatsBuckets(window)).toEqual({ count: 4, intervalMs: 3_600_000 });
    expect(
      runStatsBuckets({ startDate, endDate: startDate, maxBuckets: 0 }),
    ).toEqual({ count: 1, intervalMs: 1000 });
  });
});

describe("summarizeRunStats", () => {
  test("adds up the summaries and the runs of one window", () => {
    const stats = summarizeRunStats({
      ...window,
      percentiles: new Map([[null, 350], [0, 300]]),
      parts: [
        part({ bucket: 0, runCount: 3, healthy: 3 }),
        part({ runCount: 3, healthy: 2, unhealthy: 1, latencySumMs: 600, latencyCount: 3, minLatencyMs: 100, maxLatencyMs: 300 }),
        part({ runCount: 1, degraded: 1, latencySumMs: 400, latencyCount: 1, minLatencyMs: 400, maxLatencyMs: 400, firstRunAt: new Date("2026-06-10T03:00:00Z") }),
      ],
    });
    expect(stats.total).toEqual({
      runCount: 4, healthy: 2, degraded: 1, unhealthy: 1, uptimePct: 50,
      avgLatencyMs: 250, minLatencyMs: 100, maxLatencyMs: 400, p95LatencyMs: 350,
    });
    expect(stats.buckets[0]?.p95LatencyMs).toBe(300);
    expect(stats.window).toEqual({ start: startDate.toISOString(), end: endDate.toISOString() });
    expect(stats.firstRunAt).toBe(startDate.toISOString());
  });

  test("orders the buckets, joins both sources of one bucket and leaves gaps out", () => {
    const stats = summarizeRunStats({
      ...window,
      parts: [
        part({ bucket: 2, runCount: 1, healthy: 1 }),
        part({ bucket: 0, runCount: 1, healthy: 1 }),
        part({ bucket: 0, runCount: 1, unhealthy: 1 }),
      ],
    });
    expect(stats.bucketIntervalSeconds).toBe(3600);
    expect(stats.buckets).toEqual([
      { start: "2026-06-10T00:00:00.000Z", end: "2026-06-10T01:00:00.000Z", runCount: 2, healthy: 1, degraded: 0, unhealthy: 1, uptimePct: 50 },
      { start: "2026-06-10T02:00:00.000Z", end: "2026-06-10T03:00:00.000Z", runCount: 1, healthy: 1, degraded: 0, unhealthy: 0, uptimePct: 100 },
    ]);
  });

  test("an empty window yields zeroed totals and no buckets", () => {
    const stats = summarizeRunStats({ ...window, parts: [] });
    expect(stats.total).toEqual({ runCount: 0, healthy: 0, degraded: 0, unhealthy: 0, uptimePct: 0 });
    expect(stats.buckets).toHaveLength(0);
    expect(stats.firstRunAt).toBeUndefined();
  });
});
