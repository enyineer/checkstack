import { describe, it, expect } from "bun:test";
import type {
  CounterKind,
  LabelFilter,
  MetricType,
} from "@checkstack/metricstream-common";
import type { SeriesCumulativePoint, SeriesWindowAggregate } from "../storage";
import type { MetricStreamHealthReader } from "./reader";
import type { MetricStreamHealthClient } from "./strategy";
import { MetricWindowCollector } from "./metric-window-collector";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
/** First failing rule's message (v2 engine), or null when every rule passes. */
function firstRuleFailure({
  rules,
  result,
}: {
  rules: unknown;
  result: Record<string, unknown>;
}): string | null {
  const evaluation = evaluateAssertionSet({
    set: normalizeAssertionSet(rules),
    result,
  });
  return evaluation.verdict === "healthy"
    ? null
    : (evaluation.summary ?? "Rule failed");
}


// Ratio mode of the metric-window collector, end to end over an IN-MEMORY reader
// (the DB-backed reader is covered by health.it.test.ts). Each scenario seeds
// per-minute samples and checks the numerator, the denominator and the ratio.

const MINUTE = 60_000;
const BASE = Date.parse("2026-06-01T12:00:00.000Z");
// 12:05:30 -> a 300s window covers the complete minutes 12:00..12:04.
const NOW = new Date(BASE + 5 * MINUTE + 30_000);
const CREATED = new Date("2026-01-01T00:00:00.000Z");

interface FakeSeries {
  id: string;
  labels: Record<string, string>;
  /** One sample per minute offset from BASE. */
  points: Array<{ minute: number; value: number }>;
}

interface FakeMetric {
  type: MetricType;
  counterKind: CounterKind | null;
  series: FakeSeries[];
}

function matches(labels: Record<string, string>, filters: LabelFilter[]) {
  return filters.every(({ key, value }) => labels[key] === value);
}

/** A minimal reader over in-memory per-minute samples. */
function fakeReader(
  metrics: Record<string, FakeMetric>,
): MetricStreamHealthReader {
  const allSeries = () =>
    Object.values(metrics).flatMap((metric) =>
      metric.series.map((series) => ({ metric, series })),
    );
  const inWindow = (minute: number, from: Date, to: Date) => {
    const ts = BASE + minute * MINUTE;
    return ts >= from.getTime() && ts < to.getTime();
  };
  return {
    streamId: "s1",
    streamCreatedAt: CREATED,
    async resolveSelection({ metricName, labelFilters, withLabels }) {
      const metric = metrics[metricName];
      const series = (metric?.series ?? []).filter((s) =>
        matches(s.labels, labelFilters),
      );
      return {
        seriesIds: series.map((s) => s.id),
        metricType: metric?.type ?? null,
        counterKind: metric?.counterKind ?? null,
        lastSampleAt: series.length > 0 ? new Date(NOW.getTime() - 30_000) : null,
        ...(withLabels ? { seriesLabels: series.map((s) => s.labels) } : {}),
      };
    },
    async readPerSeriesWindowAggregates({ seriesIds, from, to }) {
      const out = new Map<string, SeriesWindowAggregate>();
      for (const id of seriesIds) {
        const agg = await this.readWindowAggregate({ seriesIds: [id], from, to });
        if (agg.sampleCount > 0) out.set(id, agg);
      }
      return out;
    },
    async readWindowAggregate({ seriesIds, from, to }) {
      const agg: SeriesWindowAggregate = {
        sampleCount: 0,
        sum: 0,
        min: null,
        max: null,
        last: null,
        lastTs: null,
        deltaSum: 0,
        seriesCount: 0,
      };
      for (const { metric, series } of allSeries()) {
        if (!seriesIds.includes(series.id)) continue;
        const points = series.points.filter((p) =>
          inWindow(p.minute, from, to),
        );
        if (points.length > 0) agg.seriesCount += 1;
        for (const p of points) {
          const ts = new Date(BASE + p.minute * MINUTE);
          agg.sampleCount += 1;
          agg.sum += p.value;
          agg.min = agg.min === null ? p.value : Math.min(agg.min, p.value);
          agg.max = agg.max === null ? p.value : Math.max(agg.max, p.value);
          if (agg.lastTs === null || ts >= agg.lastTs) {
            agg.last = p.value;
            agg.lastTs = ts;
          }
          if (metric.counterKind === "delta") agg.deltaSum += p.value;
        }
      }
      return agg;
    },
    async readCumulativePoints({ seriesIds, from, to }) {
      const out: SeriesCumulativePoint[] = [];
      for (const { series } of allSeries()) {
        if (!seriesIds.includes(series.id)) continue;
        for (const p of series.points) {
          if (!inWindow(p.minute, from, to)) continue;
          const ts = new Date(BASE + p.minute * MINUTE);
          out.push({ seriesId: series.id, bucketStart: ts, last: p.value, lastTs: ts });
        }
      }
      return out.toSorted((a, b) =>
        a.seriesId === b.seriesId
          ? a.bucketStart.getTime() - b.bucketStart.getTime()
          : a.seriesId < b.seriesId
            ? -1
            : 1,
      );
    },
  };
}

function clientFor(metrics: Record<string, FakeMetric>): MetricStreamHealthClient {
  return {
    streamId: "s1",
    reader: fakeReader(metrics),
    exec: () => Promise.reject(new Error("no exec")),
  };
}

/** Cumulative counter samples for minutes 0..n-1. */
const cumulative = (...values: number[]) =>
  values.map((value, minute) => ({ minute, value }));

/** Traefik-style requests_total with one series per status code. */
function traefik({
  ok,
  errors,
}: {
  ok: number[];
  errors: number[];
}): Record<string, FakeMetric> {
  return {
    traefik_service_requests_total: {
      type: "counter",
      counterKind: "cumulative",
      series: [
        { id: "code-200", labels: { code: "200" }, points: cumulative(...ok) },
        { id: "code-502", labels: { code: "502" }, points: cumulative(...errors) },
      ],
    },
  };
}

const collector = new MetricWindowCollector({ now: () => NOW });

async function run({
  metrics,
  config,
}: {
  metrics: Record<string, FakeMetric>;
  config: Partial<Parameters<typeof collector.execute>[0]["config"]> & {
    metricName: string;
  };
}) {
  return collector.execute({
    config: {
      labelFilters: [],
      denominatorLabelFilters: [],
      windowSeconds: 300,
      ...config,
    },
    client: clientFor(metrics),
    pluginId: "metricstream",
  });
}

const errorRateConfig = {
  metricName: "traefik_service_requests_total",
  labelFilters: [{ key: "code", value: "502" }],
  denominatorMetricName: "traefik_service_requests_total",
  numeratorField: "increase" as const,
  denominatorField: "increase" as const,
};

describe("metric-window ratio mode", () => {
  it("divides the same metric with different label filters (counter/counter)", async () => {
    // 200s: +100 per minute over 4 intervals = 400; 502s: +5 per minute = 20.
    // Denominator = ALL codes = 420. Ratio = 20 / 420.
    const { result, error } = await run({
      metrics: traefik({
        ok: [1000, 1100, 1200, 1300, 1400],
        errors: [50, 55, 60, 65, 70],
      }),
      config: errorRateConfig,
    });
    expect(error).toBeUndefined();
    expect(result.increase).toBe(20); // the plain fields keep describing the numerator
    expect(result.denominatorValue).toBe(420);
    expect(result.ratioEvaluated).toBe(true);
    expect(result.ratio).toBeCloseTo(20 / 420, 6);
    expect(result.denominatorSampleCount).toBe(10);
  });

  it("handles a counter reset inside the window on the NUMERATOR side", async () => {
    // 502s restart: 50 -> 55 -> [reset] 3 -> 8 -> 13 => +5 +3 +5 +5 = 18.
    const { result } = await run({
      metrics: traefik({
        ok: [1000, 1100, 1200, 1300, 1400],
        errors: [50, 55, 3, 8, 13],
      }),
      config: errorRateConfig,
    });
    expect(result.increase).toBe(18);
    expect(result.denominatorValue).toBe(418);
    expect(result.ratio).toBeCloseTo(18 / 418, 6);
  });

  it("handles a counter reset inside the window on the DENOMINATOR side", async () => {
    // 200s restart: 1000 -> 1100 -> [reset] 40 -> 140 -> 240 => 100+40+100+100 = 340.
    const { result } = await run({
      metrics: traefik({
        ok: [1000, 1100, 40, 140, 240],
        errors: [50, 55, 60, 65, 70],
      }),
      config: errorRateConfig,
    });
    expect(result.denominatorValue).toBe(360); // 340 + 20
    expect(result.ratio).toBeCloseTo(20 / 360, 6);
    // A reset must never produce a negative or > 1 error rate.
    expect(result.ratio).toBeGreaterThan(0);
    expect(result.ratio).toBeLessThan(1);
  });

  it("skips the ratio when the denominator is 0 (no traffic)", async () => {
    const { result, error } = await run({
      metrics: traefik({ ok: [5, 5, 5, 5, 5], errors: [1, 1, 1, 1, 1] }),
      config: errorRateConfig,
    });
    expect(error).toBeUndefined();
    expect(result.denominatorValue).toBe(0);
    expect(result.ratioEvaluated).toBe(false);
    expect(result.ratio).toBe(0);
  });

  it("skips the ratio when the denominator has no samples at all", async () => {
    const { result } = await run({
      metrics: traefik({ ok: [1, 2, 3, 4, 5], errors: [0, 1, 1, 1, 1] }),
      config: { ...errorRateConfig, denominatorMetricName: "never_seen_total" },
    });
    expect(result.denominatorSampleCount).toBe(0);
    expect(result.ratioEvaluated).toBe(false);
    expect(result.ratio).toBe(0);
  });

  it("skips the ratio below minDenominator (1 error out of 2 requests at night)", async () => {
    const { result } = await run({
      metrics: traefik({ ok: [10, 10, 10, 11, 11], errors: [0, 0, 0, 0, 1] }),
      config: { ...errorRateConfig, minDenominator: 20 },
    });
    expect(result.denominatorValue).toBe(2);
    expect(result.ratioEvaluated).toBe(false);
    expect(result.ratio).toBe(0);
    // A skipped ratio does not fail a `ratio < 0.02` error-rate assertion ...
    expect(
      firstRuleFailure({ rules: [{ field: "ratio", operator: "lessThan", value: 0.02 }], result: result }),
    ).toBeNull();
    // ... and the documented pairing makes it explicit when wanted.
    expect(
      firstRuleFailure({ rules: [{ field: "ratioEvaluated", operator: "isTrue" }], result: result }),
    ).not.toBeNull();
  });

  it("evaluates the ratio at exactly minDenominator", async () => {
    const { result } = await run({
      metrics: traefik({ ok: [0, 5, 10, 15, 19], errors: [0, 0, 0, 0, 1] }),
      config: { ...errorRateConfig, minDenominator: 20 },
    });
    expect(result.denominatorValue).toBe(20);
    expect(result.ratioEvaluated).toBe(true);
    expect(result.ratio).toBe(0.05);
  });

  it("reports ratio 0 (still evaluated) when the numerator selection has no series", async () => {
    const { result } = await run({
      metrics: traefik({ ok: [0, 100, 200, 300, 400], errors: [] }),
      config: { ...errorRateConfig, labelFilters: [{ key: "code", value: "504" }] },
    });
    expect(result.sampleCount).toBe(0);
    expect(result.ratioEvaluated).toBe(true);
    expect(result.ratio).toBe(0);
  });

  it("divides two gauges (postgres backends / max connections)", async () => {
    const { result, error } = await run({
      metrics: {
        "postgresql.backends": {
          type: "gauge",
          counterKind: null,
          series: [{ id: "b", labels: {}, points: cumulative(40, 60, 85) }],
        },
        "postgresql.connection.max": {
          type: "gauge",
          counterKind: null,
          series: [{ id: "m", labels: {}, points: cumulative(100, 100, 100) }],
        },
      },
      config: {
        metricName: "postgresql.backends",
        denominatorMetricName: "postgresql.connection.max",
        numeratorField: "lastValue",
        denominatorField: "lastValue",
      },
    });
    expect(error).toBeUndefined();
    expect(result.ratio).toBe(0.85);
    expect(result.ratioEvaluated).toBe(true);
  });

  it("computes a mean latency from histogram _sum / _count", async () => {
    const { result } = await run({
      metrics: {
        duration_seconds_sum: {
          type: "counter",
          counterKind: "cumulative",
          series: [{ id: "s", labels: {}, points: cumulative(10, 12, 14) }],
        },
        duration_seconds_count: {
          type: "counter",
          counterKind: "cumulative",
          series: [{ id: "c", labels: {}, points: cumulative(100, 120, 140) }],
        },
      },
      config: {
        metricName: "duration_seconds_sum",
        denominatorMetricName: "duration_seconds_count",
        numeratorField: "increase",
        denominatorField: "increase",
      },
    });
    expect(result.ratio).toBe(0.1); // 4s over 40 requests = 100ms mean
  });

  it("surfaces a counter-only field on a gauge as a config error", async () => {
    const { result, error } = await run({
      metrics: {
        free: {
          type: "gauge",
          counterKind: null,
          series: [{ id: "f", labels: {}, points: cumulative(4, 4, 4) }],
        },
        total: {
          type: "gauge",
          counterKind: null,
          series: [{ id: "t", labels: {}, points: cumulative(16, 16, 16) }],
        },
      },
      config: {
        metricName: "free",
        denominatorMetricName: "total",
        numeratorField: "lastValue",
        denominatorField: "increase",
      },
    });
    expect(error).toContain("denominator metric is a gauge");
    expect(result.ratioEvaluated).toBe(false);
  });

  it("omits the ratio fields when no denominator is configured", async () => {
    const { result } = await run({
      metrics: traefik({ ok: [1, 2, 3, 4, 5], errors: [0, 1, 2, 3, 4] }),
      config: { metricName: "traefik_service_requests_total" },
    });
    expect(result.ratio).toBeUndefined();
    expect(result.ratioEvaluated).toBeUndefined();
    expect(result.increase).toBe(8);
  });
});

/** tRPC-style call counter with one series per (procedure, status). */
function trpc(
  series: Array<{ procedure?: string; status: string; points: number[] }>,
): Record<string, FakeMetric> {
  return {
    trpc_calls: {
      type: "counter",
      counterKind: "cumulative",
      series: series.map(({ procedure, status, points }, i) => ({
        id: `s${i}`,
        labels: { ...(procedure ? { procedure } : {}), status },
        points: cumulative(...points),
      })),
    },
  };
}

const perProcedureConfig = {
  metricName: "trpc_calls",
  labelFilters: [{ key: "status", value: "error" }],
  denominatorMetricName: "trpc_calls",
  numeratorField: "increase" as const,
  denominatorField: "increase" as const,
  groupBy: "procedure",
};

describe("metric-window ratio groupBy", () => {
  it("reports the worst group across two procedures", async () => {
    // getUser: 4 errors / (100 ok + 4) ; listOrders: 20 errors / (80 ok + 20).
    const { result, error } = await run({
      metrics: trpc([
        { procedure: "getUser", status: "ok", points: [0, 25, 50, 75, 100] },
        { procedure: "getUser", status: "error", points: [0, 1, 2, 3, 4] },
        { procedure: "listOrders", status: "ok", points: [0, 20, 40, 60, 80] },
        { procedure: "listOrders", status: "error", points: [0, 5, 10, 15, 20] },
      ]),
      config: perProcedureConfig,
    });
    expect(error).toBeUndefined();
    expect(result.worstGroup).toBe("listOrders");
    expect(result.worstGroupRatio).toBeCloseTo(0.2, 6);
    expect(result.groupsEvaluated).toBe(2);
    // The overall ratio is still the global one: 24 / 204.
    expect(result.ratio).toBeCloseTo(24 / 204, 6);
    expect(result.ratioEvaluated).toBe(true);
    expect(
      firstRuleFailure({ rules: [{ field: "worstGroupRatio", operator: "lessThan", value: 0.05 }], result: result }),
    ).not.toBeNull();
  });

  it("applies minDenominator per group", async () => {
    // rarelyCalled: 1 error / 2 calls (50%) is below minDenominator 20 and skipped.
    const { result } = await run({
      metrics: trpc([
        { procedure: "getUser", status: "ok", points: [0, 25, 50, 75, 100] },
        { procedure: "getUser", status: "error", points: [0, 1, 2, 3, 4] },
        { procedure: "rarelyCalled", status: "ok", points: [0, 0, 1, 1, 1] },
        { procedure: "rarelyCalled", status: "error", points: [0, 0, 0, 1, 1] },
      ]),
      config: { ...perProcedureConfig, minDenominator: 20 },
    });
    expect(result.worstGroup).toBe("getUser");
    expect(result.worstGroupRatio).toBeCloseTo(4 / 104, 6);
    expect(result.groupsEvaluated).toBe(1);
  });

  it("evaluates a group present only in the denominator as ratio 0", async () => {
    const { result } = await run({
      metrics: trpc([
        { procedure: "healthy", status: "ok", points: [0, 10, 20, 30, 40] },
      ]),
      config: perProcedureConfig,
    });
    expect(result.worstGroup).toBe("healthy");
    expect(result.worstGroupRatio).toBe(0);
    expect(result.groupsEvaluated).toBe(1);
  });

  it("skips a group present only in the numerator (no denominator)", async () => {
    const { result } = await run({
      metrics: {
        ...trpc([
          { procedure: "getUser", status: "ok", points: [0, 25, 50, 75, 100] },
          { procedure: "getUser", status: "error", points: [0, 1, 2, 3, 4] },
          { procedure: "orphan", status: "error", points: [0, 5, 10, 15, 20] },
        ]),
      },
      config: {
        ...perProcedureConfig,
        denominatorLabelFilters: [{ key: "status", value: "ok" }],
      },
    });
    expect(result.worstGroup).toBe("getUser");
    expect(result.worstGroupRatio).toBeCloseTo(4 / 100, 6);
    expect(result.groupsEvaluated).toBe(1);
  });

  it("leaves series without the groupBy label out of every group", async () => {
    const { result } = await run({
      metrics: trpc([
        { procedure: "getUser", status: "ok", points: [0, 25, 50, 75, 100] },
        { status: "error", points: [0, 50, 100, 150, 200] },
      ]),
      config: perProcedureConfig,
    });
    expect(result.worstGroup).toBe("getUser");
    expect(result.worstGroupRatio).toBe(0);
    // ...but they still count towards the overall ratio: 200 / 300.
    expect(result.ratio).toBeCloseTo(200 / 300, 6);
  });

  it("picks the alphabetically first group on a tie", async () => {
    const { result } = await run({
      metrics: trpc([
        { procedure: "b", status: "ok", points: [0, 9, 18, 27, 36] },
        { procedure: "b", status: "error", points: [0, 1, 2, 3, 4] },
        { procedure: "a", status: "ok", points: [0, 9, 18, 27, 36] },
        { procedure: "a", status: "error", points: [0, 1, 2, 3, 4] },
      ]),
      config: perProcedureConfig,
    });
    expect(result.worstGroup).toBe("a");
    expect(result.worstGroupRatio).toBeCloseTo(0.1, 6);
  });

  it("matches the ungrouped ratio and reports no worst group when nothing qualifies", async () => {
    const metrics = trpc([
      { procedure: "getUser", status: "ok", points: [0, 1, 2, 3, 4] },
      { procedure: "getUser", status: "error", points: [0, 0, 1, 1, 1] },
    ]);
    const grouped = await run({
      metrics,
      config: { ...perProcedureConfig, minDenominator: 100 },
    });
    const { groupBy: _unused, ...ungroupedConfig } = perProcedureConfig;
    const ungrouped = await run({
      metrics,
      config: { ...ungroupedConfig, minDenominator: 100 },
    });
    expect(grouped.result.ratio).toBe(ungrouped.result.ratio);
    expect(grouped.result.ratioEvaluated).toBe(false);
    expect(grouped.result.increase).toBe(ungrouped.result.increase);
    expect(grouped.result.worstGroup).toBe("");
    expect(grouped.result.worstGroupRatio).toBe(0);
    expect(grouped.result.groupsEvaluated).toBe(0);
    expect(ungrouped.result.worstGroup).toBeUndefined();
  });
});

describe("metric-window ratio aggregation", () => {
  it("averages only evaluated ratios", () => {
    const run = (ratio: number, ratioEvaluated: boolean) => ({
      status: "healthy" as const,
      metadata: {
        lastValue: 0,
        avgValue: 0,
        minValue: 0,
        maxValue: 0,
        sampleCount: 0,
        seriesCount: 0,
        ratePerSecond: 0,
        increase: 0,
        secondsSinceLastSample: 0,
        ratio,
        ratioEvaluated,
      },
    });
    const first = collector.mergeResult({ existing: undefined, run: run(0.1, true) });
    const second = collector.mergeResult({ existing: first, run: run(0, false) });
    const third = collector.mergeResult({ existing: second, run: run(0.3, true) });
    expect(third.avgRatio.avg).toBeCloseTo(0.2, 6);
  });
});
