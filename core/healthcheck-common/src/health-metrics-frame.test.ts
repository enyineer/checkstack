import { describe, expect, it } from "bun:test";
import { HealthMetricsQuerySchema } from "./dashboard-data-sources";
import {
  bucketValue,
  buildMetricsFrame,
  clampTargetPoints,
  describeMetricsQuery,
  metricUnit,
  resolveTargetChecks,
  type MetricBucket,
} from "./health-metrics-frame";

function bucket(overrides: Partial<MetricBucket> & { hour: number }): MetricBucket {
  const { hour, ...rest } = overrides;
  return {
    bucketStart: new Date(Date.UTC(2026, 0, 1, hour)),
    runCount: 4,
    unhealthyCount: 1,
    successRate: 0.75,
    avgLatencyMs: 120,
    minLatencyMs: 80,
    maxLatencyMs: 300,
    p95LatencyMs: 250,
    ...rest,
  };
}

describe("metricUnit", () => {
  it("maps latency to ms, success rate to percent, counts to count", () => {
    expect(metricUnit({ metric: "latencyAvg" })).toBe("ms");
    expect(metricUnit({ metric: "latencyP95" })).toBe("ms");
    expect(metricUnit({ metric: "successRate" })).toBe("percent");
    expect(metricUnit({ metric: "runCount" })).toBe("count");
    expect(metricUnit({ metric: "failures" })).toBe("count");
  });
});

describe("bucketValue", () => {
  it("scales the 0..1 success ratio to 0..100", () => {
    expect(bucketValue({ bucket: bucket({ hour: 0 }), metric: "successRate" })).toBe(75);
  });

  it("returns null success rate for buckets without runs (not a 0% outage)", () => {
    const empty = bucket({ hour: 0, runCount: 0, successRate: 0 });
    expect(bucketValue({ bucket: empty, metric: "successRate" })).toBeNull();
  });

  it("reads each latency field and nulls missing ones", () => {
    const b = bucket({ hour: 0 });
    expect(bucketValue({ bucket: b, metric: "latencyAvg" })).toBe(120);
    expect(bucketValue({ bucket: b, metric: "latencyMin" })).toBe(80);
    expect(bucketValue({ bucket: b, metric: "latencyMax" })).toBe(300);
    expect(bucketValue({ bucket: b, metric: "latencyP95" })).toBe(250);
    const noLatency = bucket({ hour: 0, avgLatencyMs: undefined });
    expect(bucketValue({ bucket: noLatency, metric: "latencyAvg" })).toBeNull();
  });

  it("maps failures to the unhealthy count and runCount through", () => {
    const b = bucket({ hour: 0 });
    expect(bucketValue({ bucket: b, metric: "failures" })).toBe(1);
    expect(bucketValue({ bucket: b, metric: "runCount" })).toBe(4);
  });
});

describe("buildMetricsFrame", () => {
  it("merges the fan-out into one series per check, sorted by time", () => {
    const frame = buildMetricsFrame({
      metric: "latencyAvg",
      checks: [
        {
          configurationId: "a",
          name: "API",
          buckets: [
            bucket({ hour: 2, avgLatencyMs: 30 }),
            bucket({ hour: 1, avgLatencyMs: 20 }),
          ],
        },
        { configurationId: "b", name: "DB", buckets: [bucket({ hour: 1 })] },
      ],
    });
    expect(frame.kind).toBe("timeseries");
    expect(frame.series.map((s) => [s.id, s.name, s.unit])).toEqual([
      ["a", "API", "ms"],
      ["b", "DB", "ms"],
    ]);
    expect(frame.series[0].points).toEqual([
      { t: Date.UTC(2026, 0, 1, 1), v: 20 },
      { t: Date.UTC(2026, 0, 1, 2), v: 30 },
    ]);
  });

  it("accepts ISO-string bucket starts", () => {
    const frame = buildMetricsFrame({
      metric: "runCount",
      checks: [
        {
          configurationId: "a",
          name: "API",
          buckets: [{ ...bucket({ hour: 0 }), bucketStart: "2026-01-01T00:00:00.000Z" }],
        },
      ],
    });
    expect(frame.series[0].points).toEqual([{ t: Date.UTC(2026, 0, 1), v: 4 }]);
  });

  it("yields empty series for checks without data and no series without checks", () => {
    expect(
      buildMetricsFrame({
        metric: "successRate",
        checks: [{ configurationId: "a", name: "API", buckets: [] }],
      }).series[0].points,
    ).toEqual([]);
    expect(buildMetricsFrame({ metric: "successRate", checks: [] }).series).toEqual([]);
  });
});

describe("resolveTargetChecks", () => {
  const configurations = [
    { id: "a", name: "API" },
    { id: "b", name: "DB" },
  ];

  it("targets every check for the empty id", () => {
    expect(resolveTargetChecks({ configurationId: "", configurations })).toEqual(
      configurations,
    );
  });

  it("targets the selected check, falling back to neutral words as the name", () => {
    expect(resolveTargetChecks({ configurationId: "b", configurations })).toEqual([
      { id: "b", name: "DB" },
    ]);
    expect(
      resolveTargetChecks({ configurationId: "zz", configurations: [] }),
    ).toEqual([{ id: "zz", name: "Unknown check" }]);
  });
});

describe("clampTargetPoints", () => {
  it("clamps to the API's 10..2000 range", () => {
    expect(clampTargetPoints({ maxDataPoints: 3 })).toBe(10);
    expect(clampTargetPoints({ maxDataPoints: 640.4 })).toBe(640);
    expect(clampTargetPoints({ maxDataPoints: 99_999 })).toBe(2000);
    expect(clampTargetPoints({ maxDataPoints: Number.NaN })).toBe(500);
  });
});

describe("HealthMetricsQuerySchema", () => {
  it("applies defaults to a partial query", () => {
    expect(HealthMetricsQuerySchema.parse({})).toEqual({
      configurationId: "",
      metric: "latencyAvg",
    });
  });

  it("describes the query", () => {
    expect(
      describeMetricsQuery({
        query: { configurationId: "", metric: "successRate" },
      }),
    ).toBe("Success rate - All checks");
  });
});
