import { describe, expect, test } from "bun:test";
import type {
  LogEvent,
  LogPattern,
  PatternBucketPoint,
  SeverityBucketPoint,
} from "@checkstack/logstream-common";
import {
  LogsQuerySchema,
  bandToLogLevel,
  defaultLogsQuery,
  describeLogsQuery,
  eventsToLogsFrame,
  flattenAttributes,
  patternBucketsToFrame,
  severityBucketsToFrame,
  stringifyBody,
} from "./logs-data-source.logic";

const T0 = Date.UTC(2026, 0, 1, 12, 0);
const T1 = T0 + 60_000;
const T2 = T0 + 120_000;

function event(overrides: Partial<LogEvent> = {}): LogEvent {
  return {
    id: "1",
    streamId: "s1",
    ts: new Date(T0),
    observedAt: new Date(T0),
    severityNumber: 9,
    severityText: "INFO",
    band: "info",
    body: "hello",
    attributes: null,
    resource: null,
    patternId: null,
    traceId: null,
    spanId: null,
    ...overrides,
  };
}

function pattern(overrides: Partial<LogPattern> & { id: string }): LogPattern {
  return {
    streamId: "s1",
    template: `template ${overrides.id}`,
    tokenCount: 2,
    firstSeenAt: new Date(T0),
    lastSeenAt: new Date(T0),
    sampleBody: "",
    totalCount: 0,
    severityMax: 9,
    band: "info",
    origin: "mined",
    hidden: false,
    mute: null,
    ...overrides,
  };
}

describe("LogsQuerySchema", () => {
  test("applies defaults", () => {
    expect(defaultLogsQuery()).toEqual({
      streamId: "",
      mode: "volume",
      text: "",
      severityBands: [],
      limit: 100,
    });
  });

  test("rejects out-of-range limits", () => {
    expect(LogsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(LogsQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(LogsQuerySchema.safeParse({ limit: 200 }).success).toBe(true);
  });
});

describe("bandToLogLevel", () => {
  test("maps every band 1:1 and unknowns to unknown", () => {
    for (const band of ["trace", "debug", "info", "warn", "error", "fatal"]) {
      expect(bandToLogLevel(band)).toBe(band as never);
    }
    expect(bandToLogLevel("critical")).toBe("unknown");
    expect(bandToLogLevel(null)).toBe("unknown");
  });
});

describe("stringifyBody", () => {
  test("passes strings through and stringifies the rest", () => {
    expect(stringifyBody("x")).toBe("x");
    expect(stringifyBody(null)).toBe("");
    expect(stringifyBody(undefined)).toBe("");
    expect(stringifyBody(42)).toBe("42");
    expect(stringifyBody(false)).toBe("false");
    expect(stringifyBody({ a: 1, b: [1, 2] })).toBe('{"a":1,"b":[1,2]}');
  });

  test("does not throw on cyclic bodies", () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(stringifyBody(cyclic)).toBe("[object Object]");
  });
});

describe("flattenAttributes", () => {
  test("flattens nested objects to dot paths with string values", () => {
    expect(
      flattenAttributes({
        attributes: {
          http: { method: "GET", status: 500 },
          tags: ["a", "b"],
          ok: true,
          none: null,
        },
      }),
    ).toEqual({
      shown: {
        "http.method": "GET",
        "http.status": "500",
        tags: '["a","b"]',
        ok: "true",
        none: "",
      },
      omitted: 0,
    });
  });

  test("caps the entry count and returns undefined when empty", () => {
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`k${i}`, i]),
    );
    const capped = flattenAttributes({ attributes: many });
    expect(Object.keys(capped?.shown ?? {})).toHaveLength(20);
    expect(capped?.omitted).toBe(10);
    expect(flattenAttributes({ attributes: many, max: 3 })).toEqual({
      shown: { k0: "0", k1: "1", k2: "2" },
      omitted: 27,
    });
    expect(flattenAttributes({ attributes: null })).toBeUndefined();
    expect(flattenAttributes({ attributes: {} })).toBeUndefined();
  });
});

describe("eventsToLogsFrame", () => {
  test("maps events to log entries", () => {
    const frame = eventsToLogsFrame({
      hasMore: false,
      events: [
        event({
          id: "7",
          band: "error",
          body: "boom",
          attributes: { user: "u1" },
          traceId: "abc",
        }),
        event({ id: "8" }),
      ],
    });
    expect(frame).toEqual({
      kind: "logs",
      entries: [
        {
          id: "7",
          ts: T0,
          level: "error",
          message: "boom",
          attributes: { user: "u1" },
          traceId: "abc",
        },
        { id: "8", ts: T0, level: "info", message: "hello" },
      ],
    });
  });
});

describe("what a frame leaves out is said", () => {
  test("older log lines", () => {
    const frame = eventsToLogsFrame({ events: [event({ id: "1" }), event({ id: "2" })], hasMore: true });
    expect(frame.notice).toBe("Newest 2 lines shown, there are older ones.");
  });

  test("attributes over the cap", () => {
    const attributes = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`k${i}`, i]));
    const frame = eventsToLogsFrame({ events: [event({ id: "1", attributes })], hasMore: false });
    expect(frame.entries[0].omittedAttributes).toBe(5);
  });

  test("patterns after the top N", () => {
    const points = ["a", "b", "c"].map((patternId) => ({
      bucketStart: new Date(T0),
      patternId,
      count: 1,
    }));
    expect(patternBucketsToFrame({ points, patterns: [], bands: [], top: 2 }).notice).toBe(
      "2 of 3 patterns shown.",
    );
    expect(
      patternBucketsToFrame({ points, patterns: [], bands: [], top: 3 }).notice,
    ).toBeUndefined();
  });
});

describe("severityBucketsToFrame", () => {
  const points: SeverityBucketPoint[] = [
    { bucketStart: new Date(T1), band: "error", count: 2 },
    { bucketStart: new Date(T0), band: "info", count: 10 },
    { bucketStart: new Date(T2), band: "info", count: 5 },
    { bucketStart: new Date(T0), band: "trace", count: 1 },
  ];

  test("one series per present band, severity-ordered, zero-filled", () => {
    const frame = severityBucketsToFrame({ points, bands: [] });
    expect(frame.series.map((s) => s.id)).toEqual(["trace", "info", "error"]);
    expect(frame.series[1]).toEqual({
      id: "info",
      name: "Info",
      unit: "count",
      points: [
        { t: T0, v: 10 },
        { t: T1, v: 0 },
        { t: T2, v: 5 },
      ],
    });
    expect(frame.series[2].points).toEqual([
      { t: T0, v: 0 },
      { t: T1, v: 2 },
      { t: T2, v: 0 },
    ]);
  });

  test("restricts to the selected bands", () => {
    const frame = severityBucketsToFrame({ points, bands: ["error"] });
    expect(frame.series.map((s) => s.id)).toEqual(["error"]);
    expect(frame.series[0].points).toEqual([{ t: T1, v: 2 }]);
  });

  test("empty input -> empty frame", () => {
    expect(severityBucketsToFrame({ points: [], bands: [] })).toEqual({
      kind: "timeseries",
      series: [],
    });
  });
});

describe("patternBucketsToFrame", () => {
  test("keeps the top N patterns by total, named by template", () => {
    const points: PatternBucketPoint[] = [
      { bucketStart: new Date(T0), patternId: "a", count: 1 },
      { bucketStart: new Date(T1), patternId: "b", count: 5 },
      { bucketStart: new Date(T0), patternId: "c", count: 3 },
      { bucketStart: new Date(T1), patternId: "c", count: 3 },
    ];
    const frame = patternBucketsToFrame({
      points,
      patterns: [pattern({ id: "c", template: "GET <*> failed" })],
      bands: [],
      top: 2,
    });
    expect(frame.series.map((s) => s.id)).toEqual(["c", "b"]);
    expect(frame.series[0]).toEqual({
      id: "c",
      name: "GET <*> failed",
      unit: "count",
      points: [
        { t: T0, v: 3 },
        { t: T1, v: 3 },
      ],
    });
    // Unknown pattern -> short id fallback, zero-filled.
    expect(frame.series[1].name).toBe("Pattern b");
    expect(frame.series[1].points).toEqual([
      { t: T0, v: 0 },
      { t: T1, v: 5 },
    ]);
  });

  test("filters by pattern band when bands are selected", () => {
    const frame = patternBucketsToFrame({
      points: [
        { bucketStart: new Date(T0), patternId: "a", count: 1 },
        { bucketStart: new Date(T0), patternId: "b", count: 9 },
        { bucketStart: new Date(T0), patternId: "z", count: 9 },
      ],
      patterns: [
        pattern({ id: "a", band: "error" }),
        pattern({ id: "b", band: "info" }),
      ],
      bands: ["error"],
    });
    expect(frame.series.map((s) => s.id)).toEqual(["a"]);
  });

  test("truncates very long templates", () => {
    const frame = patternBucketsToFrame({
      points: [{ bucketStart: new Date(T0), patternId: "a", count: 1 }],
      patterns: [pattern({ id: "a", template: "x".repeat(200) })],
      bands: [],
    });
    expect(frame.series[0].name).toHaveLength(80);
    expect(frame.series[0].name.endsWith("…")).toBe(true);
  });
});

describe("describeLogsQuery", () => {
  test("summarizes mode, text and bands", () => {
    const base = defaultLogsQuery();
    expect(describeLogsQuery({ query: base })).toBe("No stream selected");
    expect(describeLogsQuery({ query: { ...base, streamId: "s" } })).toBe(
      "log volume",
    );
    expect(
      describeLogsQuery({
        query: {
          ...base,
          streamId: "s",
          mode: "events",
          text: " timeout ",
          severityBands: ["error", "fatal"],
        },
      }),
    ).toBe('log lines · "timeout" · error, fatal');
    // Text only applies to events mode.
    expect(
      describeLogsQuery({
        query: { ...base, streamId: "s", mode: "patterns", text: "x" },
      }),
    ).toBe("top patterns");
  });
});
