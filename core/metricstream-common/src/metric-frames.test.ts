import { describe, expect, it } from "bun:test";
import {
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
  metricReadSeries,
  planMetricRead,
  readAggregate,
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

describe("planMetricRead", () => {
  const from = new Date(T0);
  const to = new Date(T0 + 10 * MIN);
  const plan = (q: Partial<MetricQuery>) =>
    planMetricRead({ query: query(q), from, to, grain: "minute" });

  it("plans nothing for an incomplete query", () => {
    expect(plan({ metricName: "" })).toBeUndefined();
  });

  it("plans one aggregate read, dropping incomplete filter rows", () => {
    expect(
      plan({
        labelFilters: [
          { key: "method", value: "GET" },
          { key: "  ", value: "x" },
        ],
      }),
    ).toEqual({
      kind: "single",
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
    });
  });

  it("lets the server split by the label, with what is charted", () => {
    const grouped = plan({
      groupBy: "status",
      aggregation: "rate",
      labelFilters: [{ key: "method", value: "GET" }],
    });
    expect(grouped?.kind).toBe("byLabel");
    expect(grouped?.input).toMatchObject({
      groupBy: "status",
      aggregation: "rate",
      labelFilters: [{ key: "method", value: "GET" }],
    });
  });

  it("reads one series when a filter pins the group", () => {
    const pinned = plan({
      groupBy: "status",
      labelFilters: [{ key: "status", value: "500" }],
    });
    expect(pinned).toMatchObject({ kind: "single", id: "group:500", name: "status=500" });
    expect(pinned?.input.labelFilters).toEqual([{ key: "status", value: "500" }]);
  });

  it("keeps the filters within MAX_LABEL_FILTERS", () => {
    const filters = Array.from({ length: MAX_LABEL_FILTERS + 2 }, (_, i) => ({
      key: `k${i}`,
      value: "v",
    }));
    expect(plan({ labelFilters: filters })?.input.labelFilters).toHaveLength(MAX_LABEL_FILTERS);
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

  it("takes the rate the server measured over the real time between samples", () => {
    // The increase of 5 minutes, all in one minute's bucket.
    const rates = computeRates({
      points: [bucket({ at: T0, increase: 300, increasePerSecond: 1 })],
      grain: "minute",
      kind: { type: "counter", counterKind: "cumulative" },
    });
    expect(rates[0].v).toBe(1);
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
  const grouped = planMetricRead({
    query: query({ groupBy: "region" }),
    from,
    to,
    grain: "minute",
  });
  if (grouped?.kind !== "byLabel") throw new Error("expected a split read");
  const frame = (data: Parameters<typeof metricReadSeries>[0]["data"], seriesLimit?: number) =>
    buildMetricFrames({
      results: metricReadSeries({ plan: grouped, data } as Parameters<typeof metricReadSeries>[0]),
      aggregation: "avg",
      kind: { type: "gauge", counterKind: null },
      unit: "ms",
      metricName: "latency",
      from,
      to,
      seriesLimit,
    });

  it("marks sums as values that add up over time, and nothing else", () => {
    const additive = (aggregation: "sum" | "max") => {
      const [built] = buildMetricFrames({
        results: [{ id: "s", name: "s", data: { grain: "minute", points: [bucket({ at: T0 })] } }],
        aggregation,
        kind: { type: "gauge", counterKind: null },
        unit: "bytes",
        metricName: "sent",
        from,
        to,
      });
      return built?.kind === "timeseries" ? built.series[0]?.additive : undefined;
    };
    expect(additive("sum")).toBe(true);
    expect(additive("max")).toBeUndefined();
  });

  it("draws one series per value and one for the rest", () => {
    const frames = frame({
      grain: "minute",
      groups: [
        { value: "eu", points: [bucket({ at: T0 })] },
        { value: null, points: [] },
      ],
      other: { valueCount: 5, points: [bucket({ at: T0, sum: 40 })] },
    });
    expect(frames).toEqual([
      {
        kind: "timeseries",
        series: [
          {
            id: "group:eu",
            name: "region=eu",
            unit: "ms",
            points: [{ t: T0, v: 5 }, { t: T0 + MIN, v: null }],
          },
          {
            id: "no-label",
            name: "region=(none)",
            unit: "ms",
            points: [{ t: T0, v: null }, { t: T0 + MIN, v: null }],
          },
          {
            id: "other",
            name: "Other (5)",
            unit: "ms",
            otherCount: 5,
            points: [{ t: T0, v: 20 }, { t: T0 + MIN, v: null }],
          },
        ],
      },
    ]);
  });

  it("says when the metric has more series than one read covers", () => {
    const [limited] = frame(
      { grain: "minute", groups: [{ value: "eu", points: [] }], other: null },
      20_000,
    );
    expect(limited).toMatchObject({ notice: expect.stringContaining("20,000 series") });
  });

  it("emits no frame while nothing is loaded", () => {
    expect(frame(undefined)).toEqual([]);
  });

  it("omits the unit when it does not map", () => {
    const frames = buildMetricFrames({
      results: [{ id: "a", name: "a", data: { grain: "minute", points: [] } }],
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
