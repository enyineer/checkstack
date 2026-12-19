import { describe, expect, it } from "bun:test";
import {
  MAX_GROUP_BY_VALUES,
  MetricQuerySchema,
  type MetricQuery,
} from "./dashboard-data-source";
import { MAX_LABEL_FILTERS, type MetricBucketPoint } from "./schemas";
import {
  bucketValues,
  buildMetricFrames,
  computeRates,
  defaultMetricQuery,
  describeMetricQuery,
  fillBucketAxis,
  mapMetricUnit,
  maxEditableLabelFilters,
  planMetricSeries,
  readAggregate,
  resolveGroupValues,
  seriesUnit,
} from "./metric-frames";

const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);

function bucket(
  overrides: Partial<MetricBucketPoint> & { at: number },
): MetricBucketPoint {
  const { at, ...rest } = overrides;
  return {
    bucketStart: new Date(at),
    count: 2,
    sum: 10,
    min: 4,
    max: 6,
    last: 6,
    lastTs: new Date(at + 30_000),
    deltaSum: 0,
    increase: 0,
    ...rest,
  };
}

function query(overrides: Partial<MetricQuery> = {}): MetricQuery {
  return {
    ...defaultMetricQuery(),
    streamId: "s1",
    metricName: "http_requests_total",
    ...overrides,
  };
}

describe("MetricQuerySchema", () => {
  it("applies defaults to a partial stored query", () => {
    expect(MetricQuerySchema.parse({ streamId: "s1" })).toEqual({
      streamId: "s1",
      metricName: "",
      labelFilters: [],
      aggregation: "avg",
      groupBy: "",
    });
  });

  it("rejects unknown aggregations and too many filters", () => {
    expect(MetricQuerySchema.safeParse({ aggregation: "p99" }).success).toBe(
      false,
    );
    const filters = Array.from({ length: MAX_LABEL_FILTERS + 1 }, (_, i) => ({
      key: `k${i}`,
      value: "v",
    }));
    expect(MetricQuerySchema.safeParse({ labelFilters: filters }).success).toBe(
      false,
    );
  });

  it("reserves one filter slot for the group-by", () => {
    expect(maxEditableLabelFilters({ groupBy: "" })).toBe(MAX_LABEL_FILTERS);
    expect(maxEditableLabelFilters({ groupBy: "status" })).toBe(
      MAX_LABEL_FILTERS - 1,
    );
  });
});

describe("describeMetricQuery", () => {
  it("renders aggregation, selector and group-by", () => {
    expect(
      describeMetricQuery({
        query: query({
          labelFilters: [
            { key: "method", value: "GET" },
            { key: "", value: "ignored" },
          ],
          groupBy: "status",
        }),
      }),
    ).toBe('avg(http_requests_total{method="GET"}) by status');
  });

  it("handles a bare metric and an empty query", () => {
    expect(describeMetricQuery({ query: query({ aggregation: "rate" }) })).toBe(
      "rate(http_requests_total)",
    );
    expect(describeMetricQuery({ query: defaultMetricQuery() })).toBe(
      "No metric selected",
    );
  });
});

describe("resolveGroupValues", () => {
  it("returns nothing without a group-by", () => {
    expect(resolveGroupValues({ query: query(), labelValues: ["a"] })).toEqual(
      [],
    );
  });

  it("caps and de-duplicates looked-up values", () => {
    const values = Array.from({ length: 15 }, (_, i) => `v${i}`);
    const result = resolveGroupValues({
      query: query({ groupBy: "status" }),
      labelValues: ["v0", ...values],
    });
    expect(result).toHaveLength(MAX_GROUP_BY_VALUES);
    expect(result[0]).toBe("v0");
    expect(result[1]).toBe("v1");
  });

  it("pins the group to a filter on the group key", () => {
    expect(
      resolveGroupValues({
        query: query({
          groupBy: "status",
          labelFilters: [{ key: "status", value: "500" }],
        }),
        labelValues: undefined,
      }),
    ).toEqual(["500"]);
  });
});

describe("planMetricSeries", () => {
  const from = new Date(T0);
  const to = new Date(T0 + 10 * MIN);

  it("plans nothing for an incomplete query", () => {
    expect(
      planMetricSeries({
        query: query({ metricName: "" }),
        groupValues: [],
        from,
        to,
        grain: "minute",
      }),
    ).toEqual([]);
  });

  it("plans one aggregate read, dropping incomplete filter rows", () => {
    const plans = planMetricSeries({
      query: query({
        labelFilters: [
          { key: "method", value: "GET" },
          { key: "  ", value: "x" },
        ],
      }),
      groupValues: [],
      from,
      to,
      grain: "minute",
    });
    expect(plans).toEqual([
      {
        id: "metric",
        name: "http_requests_total",
        input: {
          streamId: "s1",
          metricName: "http_requests_total",
          from,
          to,
          grain: "minute",
          labelFilters: [{ key: "method", value: "GET" }],
        },
      },
    ]);
  });

  it("fans out one read per group value, replacing a filter on the group key", () => {
    const plans = planMetricSeries({
      query: query({
        groupBy: "status",
        labelFilters: [
          { key: "method", value: "GET" },
          { key: "status", value: "500" },
        ],
      }),
      groupValues: ["200", "500"],
      from,
      to,
      grain: "hour",
    });
    expect(plans.map((p) => [p.id, p.name])).toEqual([
      ["group:200", "status=200"],
      ["group:500", "status=500"],
    ]);
    expect(plans[0].input.labelFilters).toEqual([
      { key: "method", value: "GET" },
      { key: "status", value: "200" },
    ]);
    expect(plans[0].input.grain).toBe("hour");
  });

  it("keeps every fan-out read within MAX_LABEL_FILTERS", () => {
    const filters = Array.from({ length: MAX_LABEL_FILTERS }, (_, i) => ({
      key: `k${i}`,
      value: "v",
    }));
    const plans = planMetricSeries({
      query: query({ groupBy: "status", labelFilters: filters }),
      groupValues: ["200"],
      from,
      to,
      grain: "minute",
    });
    expect(plans[0].input.labelFilters).toHaveLength(MAX_LABEL_FILTERS);
    expect(plans[0].input.labelFilters?.at(-1)).toEqual({
      key: "status",
      value: "200",
    });
  });
});

describe("readAggregate", () => {
  const point = bucket({ at: T0 });

  it("reads each plain aggregation", () => {
    expect(readAggregate({ point, aggregation: "avg" })).toBe(5);
    expect(readAggregate({ point, aggregation: "sum" })).toBe(10);
    expect(readAggregate({ point, aggregation: "min" })).toBe(4);
    expect(readAggregate({ point, aggregation: "max" })).toBe(6);
    expect(readAggregate({ point, aggregation: "last" })).toBe(6);
    expect(readAggregate({ point, aggregation: "count" })).toBe(2);
  });

  it("returns null (not zero) for an empty bucket with null min/max", () => {
    const empty = bucket({
      at: T0,
      count: 0,
      sum: 0,
      min: null,
      max: null,
      last: null,
      lastTs: null,
    });
    expect(readAggregate({ point: empty, aggregation: "avg" })).toBeNull();
    expect(readAggregate({ point: empty, aggregation: "sum" })).toBeNull();
    expect(readAggregate({ point: empty, aggregation: "min" })).toBeNull();
    expect(readAggregate({ point: empty, aggregation: "max" })).toBeNull();
    expect(readAggregate({ point: empty, aggregation: "last" })).toBeNull();
    expect(readAggregate({ point: empty, aggregation: "count" })).toBe(0);
  });
});

describe("computeRates", () => {
  it("divides deltaSum by the bucket width for delta counters", () => {
    const rates = computeRates({
      points: [
        bucket({ at: T0, deltaSum: 120 }),
        bucket({ at: T0 + MIN, deltaSum: 0, count: 0 }),
      ],
      grain: "minute",
      kind: { type: "counter", counterKind: "delta" },
    });
    expect(rates).toEqual([
      { t: T0, v: 2 },
      { t: T0 + MIN, v: null },
    ]);
  });

  it("uses hour-wide buckets at hour grain", () => {
    const rates = computeRates({
      points: [bucket({ at: T0, deltaSum: 3600 })],
      grain: "hour",
      kind: { type: "counter", counterKind: "delta" },
    });
    expect(rates[0].v).toBe(1);
  });

  it("divides the server's per-series increase by the bucket width for cumulative counters", () => {
    const rates = computeRates({
      // Unsorted on purpose.
      points: [
        bucket({ at: T0 + MIN, increase: 30 }),
        bucket({ at: T0, increase: 120 }),
      ],
      grain: "minute",
      kind: { type: "counter", counterKind: "cumulative" },
    });
    expect(rates).toEqual([
      { t: T0, v: 2 },
      { t: T0 + MIN, v: 0.5 },
    ]);
  });

  it("ignores the cross-series bucket `last` (regression: several series in one selection)", () => {
    // Two counters (e.g. GET and POST with code=200) at ~85000 and ~3000 share a
    // selection; the bucket `last` alternates between them. Differencing it read
    // a bogus "reset" and charted a whole counter value as one minute's
    // increase (~1400/s). The real traffic is the summed per-series increase.
    const rates = computeRates({
      points: [
        bucket({ at: T0, last: 85_000, increase: 6 }),
        bucket({ at: T0 + MIN, last: 3_000, increase: 3 }),
        bucket({ at: T0 + 2 * MIN, last: 85_010, increase: 12 }),
      ],
      grain: "minute",
      kind: { type: "counter", counterKind: "cumulative" },
    });
    expect(rates.map((r) => r.v)).toEqual([0.1, 0.05, 0.2]);
  });

  it("yields null for an empty bucket (a gap, not zero)", () => {
    const rates = computeRates({
      points: [
        bucket({ at: T0, increase: 60 }),
        bucket({ at: T0 + MIN, count: 0, last: null, lastTs: null, increase: 0 }),
      ],
      grain: "minute",
      kind: { type: "counter", counterKind: null },
    });
    expect(rates.map((r) => r.v)).toEqual([1, null]);
  });

  it("treats an unknown metric type like a cumulative counter", () => {
    const rates = computeRates({
      points: [bucket({ at: T0, increase: 60 })],
      grain: "minute",
      kind: { type: null, counterKind: null },
    });
    expect(rates[0].v).toBe(1);
  });

  it("uses hour-wide buckets for cumulative increases at hour grain", () => {
    const rates = computeRates({
      points: [bucket({ at: T0, increase: 7200 })],
      grain: "hour",
      kind: { type: "counter", counterKind: "cumulative" },
    });
    expect(rates[0].v).toBe(2);
  });

  it("yields null for gauges (rate is counters-only)", () => {
    const rates = computeRates({
      points: [bucket({ at: T0 }), bucket({ at: T0 + MIN })],
      grain: "minute",
      kind: { type: "gauge", counterKind: null },
    });
    expect(rates.every((r) => r.v === null)).toBe(true);
  });

});

describe("bucketValues", () => {
  it("sorts and reads plain aggregations", () => {
    expect(
      bucketValues({
        points: [bucket({ at: T0 + MIN, max: 9 }), bucket({ at: T0, max: 3 })],
        aggregation: "max",
        grain: "minute",
        kind: { type: "gauge", counterKind: null },
      }),
    ).toEqual([
      { t: T0, v: 3 },
      { t: T0 + MIN, v: 9 },
    ]);
  });

  it("returns nothing for no buckets", () => {
    expect(
      bucketValues({
        points: [],
        aggregation: "rate",
        grain: "minute",
        kind: { type: "counter", counterKind: "cumulative" },
      }),
    ).toEqual([]);
  });
});

describe("fillBucketAxis", () => {
  it("null-fills absent buckets across the full window", () => {
    expect(
      fillBucketAxis({
        values: [{ t: T0 + MIN, v: 7 }],
        grain: "minute",
        from: new Date(T0 + 10_000),
        to: new Date(T0 + 2 * MIN + 5000),
        emptyValue: null,
      }),
    ).toEqual([
      { t: T0, v: null },
      { t: T0 + MIN, v: 7 },
      { t: T0 + 2 * MIN, v: null },
    ]);
  });

  it("zero-fills when asked (sample counts)", () => {
    const points = fillBucketAxis({
      values: [],
      grain: "minute",
      from: new Date(T0),
      to: new Date(T0 + MIN),
      emptyValue: 0,
    });
    expect(points).toEqual([
      { t: T0, v: 0 },
      { t: T0 + MIN, v: 0 },
    ]);
  });

  it("falls back to sparse values for a degenerate window", () => {
    expect(
      fillBucketAxis({
        values: [{ t: T0, v: 1 }],
        grain: "hour",
        from: new Date(T0),
        to: new Date(T0 + MIN),
        emptyValue: null,
      }),
    ).toEqual([{ t: T0, v: 1 }]);
  });
});

describe("mapMetricUnit", () => {
  it("maps declared units", () => {
    expect(mapMetricUnit({ unit: "s", metricName: "x" })).toBe("s");
    expect(mapMetricUnit({ unit: "seconds", metricName: "x" })).toBe("s");
    expect(mapMetricUnit({ unit: "ms", metricName: "x" })).toBe("ms");
    expect(mapMetricUnit({ unit: "By", metricName: "x" })).toBe("bytes");
    expect(mapMetricUnit({ unit: "bytes", metricName: "x" })).toBe("bytes");
    expect(mapMetricUnit({ unit: "%", metricName: "x" })).toBe("percent");
    expect(mapMetricUnit({ unit: "percent", metricName: "x" })).toBe("percent");
  });

  it("leaves unknown declared units undefined", () => {
    expect(mapMetricUnit({ unit: "{request}", metricName: "x_seconds" })).toBe(
      undefined,
    );
    expect(mapMetricUnit({ unit: "1", metricName: "x" })).toBeUndefined();
  });

  it("infers from Prometheus name suffixes without a declared unit", () => {
    expect(
      mapMetricUnit({ unit: null, metricName: "http_duration_seconds_sum" }),
    ).toBe("s");
    expect(
      mapMetricUnit({ unit: "", metricName: "process_cpu_seconds_total" }),
    ).toBe("s");
    expect(
      mapMetricUnit({ unit: null, metricName: "heap_bytes" }),
    ).toBe("bytes");
    expect(
      mapMetricUnit({ unit: null, metricName: "http_duration_seconds_count" }),
    ).toBeUndefined();
    expect(
      mapMetricUnit({ unit: undefined, metricName: "http_requests_total" }),
    ).toBeUndefined();
  });
});

describe("seriesUnit", () => {
  it("derives the emitted unit from the aggregation", () => {
    expect(seriesUnit({ aggregation: "avg", baseUnit: "ms" })).toBe("ms");
    expect(seriesUnit({ aggregation: "avg", baseUnit: undefined })).toBe(
      undefined,
    );
    expect(seriesUnit({ aggregation: "count", baseUnit: "ms" })).toBe("count");
    expect(seriesUnit({ aggregation: "rate", baseUnit: "bytes" })).toBe(
      "bytes/s",
    );
    expect(seriesUnit({ aggregation: "rate", baseUnit: undefined })).toBe("/s");
  });
});

describe("buildMetricFrames", () => {
  const from = new Date(T0);
  const to = new Date(T0 + MIN);
  const plans = planMetricSeries({
    query: query({ groupBy: "status" }),
    groupValues: ["200", "500"],
    from,
    to,
    grain: "minute",
  });

  it("merges fan-out results into one timeseries frame", () => {
    const frames = buildMetricFrames({
      results: [
        {
          ...plans[0],
          data: { grain: "minute", points: [bucket({ at: T0 })] },
        },
        { ...plans[1], data: { grain: "minute", points: [] } },
      ],
      aggregation: "avg",
      kind: { type: "gauge", counterKind: null },
      unit: "ms",
      metricName: "latency",
      from,
      to,
    });
    expect(frames).toEqual([
      {
        kind: "timeseries",
        series: [
          {
            id: "group:200",
            name: "status=200",
            unit: "ms",
            points: [
              { t: T0, v: 5 },
              { t: T0 + MIN, v: null },
            ],
          },
          {
            id: "group:500",
            name: "status=500",
            unit: "ms",
            points: [
              { t: T0, v: null },
              { t: T0 + MIN, v: null },
            ],
          },
        ],
      },
    ]);
  });

  it("skips unresolved reads and emits no frame when nothing loaded", () => {
    expect(
      buildMetricFrames({
        results: [{ ...plans[0], data: undefined }],
        aggregation: "avg",
        kind: { type: null, counterKind: null },
        unit: null,
        metricName: "latency",
        from,
        to,
      }),
    ).toEqual([]);
  });

  it("omits the unit when it does not map", () => {
    const frames = buildMetricFrames({
      results: [
        { ...plans[0], data: { grain: "minute", points: [] } },
      ],
      aggregation: "max",
      kind: { type: "gauge", counterKind: null },
      unit: "{thing}",
      metricName: "things",
      from,
      to,
    });
    const first = frames[0];
    expect(first.kind).toBe("timeseries");
    if (first.kind === "timeseries") {
      expect("unit" in first.series[0]).toBe(false);
    }
  });
});
