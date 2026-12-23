import { describe, expect, test } from "bun:test";
import type { TraceOpBucket, TraceSummary } from "@checkstack/tracestream-common";
import {
  TracesQuerySchema,
  averageDurationMs,
  defaultTracesQuery,
  describeTracesQuery,
  errorRatePercent,
  opBucketsToFrame,
  spansPerMinute,
  tracesToTableFrame,
} from "./traces-data-source.logic";

const T0 = Date.UTC(2026, 0, 1, 12, 0);
const T1 = T0 + 60_000;

function bucket(overrides: Partial<TraceOpBucket> = {}): TraceOpBucket {
  return {
    bucketStart: new Date(T0),
    spanCount: 10,
    errorCount: 2,
    durSumMs: 500,
    durMinMs: 10,
    durMaxMs: 200,
    p95Ms: 150,
    ...overrides,
  };
}

function trace(overrides: Partial<TraceSummary> = {}): TraceSummary {
  return {
    traceId: "t1",
    rootServiceName: "checkout",
    rootSpanName: "POST /pay",
    startTs: new Date(T0),
    durationMs: 123,
    spanCount: 7,
    errorSpanCount: 0,
    hasError: false,
    retained: true,
    lastSpanAt: new Date(T0),
    ...overrides,
  };
}

describe("TracesQuerySchema", () => {
  test("applies defaults", () => {
    expect(defaultTracesQuery()).toEqual({
      streamId: "",
      mode: "throughput",
      serviceName: "",
      spanName: "",
      onlyErrors: false,
      limit: 50,
    });
  });

  test("caps the limit at 100", () => {
    expect(TracesQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(TracesQuerySchema.safeParse({ limit: 100 }).success).toBe(true);
  });
});

describe("rate math", () => {
  test("spans per minute normalizes by grain", () => {
    expect(spansPerMinute({ spanCount: 30, grain: "minute" })).toBe(30);
    expect(spansPerMinute({ spanCount: 120, grain: "hour" })).toBe(2);
  });

  test("error rate is a percentage, null for empty buckets", () => {
    expect(errorRatePercent({ spanCount: 10, errorCount: 2 })).toBe(20);
    expect(errorRatePercent({ spanCount: 0, errorCount: 0 })).toBeNull();
  });

  test("average duration, null for empty buckets", () => {
    expect(averageDurationMs({ spanCount: 4, durSumMs: 100 })).toBe(25);
    expect(averageDurationMs({ spanCount: 0, durSumMs: 0 })).toBeNull();
  });
});

describe("opBucketsToFrame", () => {
  const buckets = [
    bucket({ bucketStart: new Date(T1), spanCount: 0, errorCount: 0, durSumMs: 0, durMinMs: null, durMaxMs: null, p95Ms: null }),
    bucket(),
  ];

  test("throughput: spans/min sorted oldest first", () => {
    const frame = opBucketsToFrame({ buckets, grain: "minute", mode: "throughput" });
    expect(frame.series).toEqual([
      {
        id: "throughput",
        name: "spans/min",
        unit: "short",
        points: [
          { t: T0, v: 10 },
          { t: T1, v: 0 },
        ],
      },
    ]);
  });

  test("throughput at hour grain divides by 60", () => {
    const frame = opBucketsToFrame({
      buckets: [bucket({ spanCount: 600 })],
      grain: "hour",
      mode: "throughput",
    });
    expect(frame.series[0].points).toEqual([{ t: T0, v: 10 }]);
  });

  test("errors: raw count", () => {
    const frame = opBucketsToFrame({ buckets, grain: "minute", mode: "errors" });
    expect(frame.series[0]).toMatchObject({ id: "errors", unit: "count" });
    expect(frame.series[0].points.map((p) => p.v)).toEqual([2, 0]);
  });

  test("errorRate: percent with null for empty buckets", () => {
    const frame = opBucketsToFrame({ buckets, grain: "minute", mode: "errorRate" });
    expect(frame.series[0]).toMatchObject({ id: "errorRate", unit: "percent" });
    expect(frame.series[0].points.map((p) => p.v)).toEqual([20, null]);
  });

  test("latency: avg / p95 / max in ms", () => {
    const frame = opBucketsToFrame({ buckets, grain: "minute", mode: "latency" });
    expect(frame.series.map((s) => [s.id, s.unit])).toEqual([
      ["avg", "ms"],
      ["p95", "ms"],
      ["max", "ms"],
    ]);
    expect(frame.series.map((s) => s.points.map((p) => p.v))).toEqual([
      [50, null],
      [150, null],
      [200, null],
    ]);
  });
});

describe("tracesToTableFrame", () => {
  test("says that older traces are missing", () => {
    expect(tracesToTableFrame({ traces: [trace(), trace()], hasMore: true }).notice).toBe(
      "Newest 2 traces shown, there are older ones.",
    );
    expect(tracesToTableFrame({ traces: [trace()], hasMore: false }).notice).toBeUndefined();
  });

  test("one row per trace with status mapping", () => {
    const frame = tracesToTableFrame({
      hasMore: false,
      traces: [
        trace(),
        trace({
          traceId: "t2",
          rootServiceName: null,
          rootSpanName: null,
          hasError: true,
        }),
      ],
    });
    expect(frame.columns.map((c) => [c.key, c.type])).toEqual([
      ["time", "time"],
      ["service", "string"],
      ["operation", "string"],
      ["duration", "number"],
      ["spans", "number"],
      ["status", "status"],
      ["traceId", "string"],
    ]);
    expect(frame.columns.find((c) => c.key === "duration")?.unit).toBe("ms");
    expect(frame.rows).toEqual([
      {
        time: T0,
        service: "checkout",
        operation: "POST /pay",
        duration: 123,
        spans: 7,
        status: "healthy",
        traceId: "t1",
      },
      {
        time: T0,
        service: "",
        operation: "",
        duration: 123,
        spans: 7,
        status: "unhealthy",
        traceId: "t2",
      },
    ]);
  });
});

describe("describeTracesQuery", () => {
  const base = { ...defaultTracesQuery(), streamId: "s" };
  test("summaries", () => {
    expect(describeTracesQuery({ query: defaultTracesQuery() })).toBe(
      "No stream selected",
    );
    expect(describeTracesQuery({ query: base })).toBe(
      "throughput · all services",
    );
    expect(
      describeTracesQuery({
        query: {
          ...base,
          mode: "errorRate",
          serviceName: "checkout",
          spanName: "POST /pay",
        },
      }),
    ).toBe("error rate · checkout/POST /pay");
    expect(
      describeTracesQuery({
        query: { ...base, mode: "traces", onlyErrors: true, serviceName: "api" },
      }),
    ).toBe("error traces · api");
  });
});
