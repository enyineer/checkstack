import type {
  RibbonCell,
  RibbonStatus,
  SeriesPoint,
  StackedBucket,
  WaterfallPhase,
} from "../../src/components/charts";

/**
 * Deterministic pseudo-random so stories are stable across reloads. A small
 * LCG is plenty for jittering sample data and stays lint-clean (no bit ops).
 */
function seededRandom(seed: number): () => number {
  let state = (seed % 2_147_483_647) + 1;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return (state - 1) / 2_147_483_646;
  };
}

const HOUR = 60 * 60 * 1000;
const BASE = Date.UTC(2026, 5, 15, 0, 0, 0);

/** A jagged but bounded latency series (raw buckets, on purpose not smooth). */
export function latencySeries({
  points = 48,
  base = 120,
  jitter = 40,
  seed = 7,
}: {
  points?: number;
  base?: number;
  jitter?: number;
  seed?: number;
} = {}): SeriesPoint[] {
  const rand = seededRandom(seed);
  return Array.from({ length: points }, (_, i) => ({
    x: BASE + i * (HOUR / 2),
    y: Math.round(base + (rand() - 0.5) * 2 * jitter + Math.sin(i / 4) * 12),
  }));
}

/** A p95 envelope sitting above the p50 series. */
export function p95Series({
  p50,
  uplift = 80,
  seed = 11,
}: {
  p50: SeriesPoint[];
  uplift?: number;
  seed?: number;
}): SeriesPoint[] {
  const rand = seededRandom(seed);
  return p50.map((p) => ({
    x: p.x,
    y: p.y === null ? null : Math.round(p.y + uplift + rand() * 30),
  }));
}

/** A column of small numbers for a sparkline. */
export function sparkValues({
  points = 24,
  base = 50,
  drift = 0.6,
  jitter = 6,
  seed = 3,
}: {
  points?: number;
  base?: number;
  drift?: number;
  jitter?: number;
  seed?: number;
} = {}): number[] {
  const rand = seededRandom(seed);
  return Array.from({ length: points }, (_, i) =>
    Math.round(base + i * drift + (rand() - 0.5) * 2 * jitter),
  );
}

/** A realistic single-run request timing waterfall (Wait is the bottleneck). */
export const sampleWaterfall: WaterfallPhase[] = [
  { id: "dns", label: "DNS", durationMs: 12 },
  { id: "tcp", label: "TCP", durationMs: 37 },
  { id: "tls", label: "TLS", durationMs: 59 },
  { id: "req", label: "Request", durationMs: 4 },
  { id: "wait", label: "Wait (TTFB)", durationMs: 271 },
  { id: "transfer", label: "Transfer", durationMs: 33 },
];

/**
 * Half-hour status-count buckets for the stacked timeline: mostly healthy,
 * with an optional incident window (degraded then unhealthy) at `incidentAt`.
 */
export function stackedStatusBuckets({
  buckets = 48,
  seed = 5,
  incidentAt,
}: {
  buckets?: number;
  seed?: number;
  incidentAt?: number;
} = {}): StackedBucket[] {
  const rand = seededRandom(seed);
  const interval = HOUR / 2;
  return Array.from({ length: buckets }, (_, i) => {
    const runCount = 28 + Math.round(rand() * 6);
    let down = 0;
    let warn = 0;
    if (incidentAt !== undefined && i >= incidentAt && i < incidentAt + 4) {
      down = Math.round(runCount * (0.4 + rand() * 0.4));
      warn = Math.round((runCount - down) * 0.5);
    } else if (rand() > 0.92) {
      warn = 1 + Math.round(rand() * 2);
    }
    return {
      start: BASE + i * interval,
      end: BASE + (i + 1) * interval,
      counts: { ok: runCount - down - warn, warn, down },
    };
  });
}

/** A mostly-healthy 90-day ribbon with a couple of incidents. */
export function uptimeCells({
  days = 90,
  seed = 5,
}: {
  days?: number;
  seed?: number;
} = {}): RibbonCell[] {
  const rand = seededRandom(seed);
  const incidents = new Map<number, RibbonStatus>([
    [23, "down"],
    [24, "warn"],
    [61, "warn"],
  ]);
  return Array.from({ length: days }, (_, i) => {
    const status: RibbonStatus = incidents.get(i) ?? (rand() > 0.97 ? "warn" : "ok");
    return { id: `day-${i}`, status, label: `Day ${i + 1}` };
  });
}

/** Constant series (every value equal): a flat, centered line. */
export function flatSeries({
  points = 24,
  value = 120,
}: {
  points?: number;
  value?: number;
} = {}): SeriesPoint[] {
  return Array.from({ length: points }, (_, i) => ({
    x: BASE + i * (HOUR / 2),
    y: value,
  }));
}

/** Dense series (e.g. a 1 s raw feed): proves the chart stays smooth with thousands of points. */
export function denseSeries({ points = 2000 }: { points?: number } = {}): SeriesPoint[] {
  const rand = seededRandom(21);
  return Array.from({ length: points }, (_, i) => ({
    x: BASE + i * 30_000,
    y: Math.round(180 + Math.sin(i / 60) * 60 + (rand() - 0.5) * 50),
  }));
}

/** Hourly series spanning several days (exercises the date-labelled time axis). */
export function multiDaySeries({
  days = 7,
  base = 140,
}: {
  days?: number;
  base?: number;
} = {}): SeriesPoint[] {
  const rand = seededRandom(33);
  return Array.from({ length: days * 24 }, (_, i) => ({
    x: BASE + i * HOUR,
    y: Math.round(base + Math.sin((i / 24) * Math.PI * 2) * 40 + (rand() - 0.5) * 30),
  }));
}

/** Daily availability percentages hovering just under 100 (zero-floor off). */
export function availabilitySeries({ days = 30 }: { days?: number } = {}): SeriesPoint[] {
  const rand = seededRandom(9);
  return Array.from({ length: days }, (_, i) => ({
    x: BASE + i * 24 * HOUR,
    y: Math.min(100, Math.round((99.6 + rand() * 0.45 - (i === 17 ? 0.9 : 0)) * 1000) / 1000),
  }));
}

/** Daily status buckets (one bar per day), for the day-granularity tooltip + axis. */
export function dailyStatusBuckets({ days = 30 }: { days?: number } = {}): StackedBucket[] {
  const rand = seededRandom(14);
  const day = 24 * HOUR;
  return Array.from({ length: days }, (_, i) => {
    const total = 1400 + Math.round(rand() * 80);
    const warn = i === 12 ? 90 : Math.round(rand() * 6);
    const down = i === 12 ? 40 : 0;
    return {
      start: BASE + i * day,
      end: BASE + (i + 1) * day,
      counts: { ok: total - warn - down, warn, down },
    };
  });
}
