/**
 * Pure, DOM-free display helpers for the healthcheck frontend's premium
 * surfaces (system overview, config list, run history, detail drawer).
 *
 * These derive the colorblind-safe status kind and the small numeric
 * figures the cards lead with, kept here so the branch logic can be
 * unit-tested without rendering React.
 */

import {
  RESULT_VERDICT_WORD,
  STATUS_WORD,
  type ResultVerdict,
  type StatusKind,
} from "@checkstack/common";
import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import { statusKindStyles, type StackedBucket } from "@checkstack/ui";

/** The status kinds a check status maps onto (a subset of `StatusKind`). */
export type HealthDisplayKind = Extract<
  StatusKind,
  "up" | "degraded" | "down" | "nodata"
>;

/**
 * Map a health-check run status to its status kind. The status model is the
 * single source of color across every healthcheck surface: `healthy` reads
 * `up`, `degraded` reads `degraded`, `unhealthy` reads `down`.
 */
export function statusToKind({
  status,
}: {
  status: HealthCheckStatus;
}): HealthDisplayKind {
  switch (status) {
    case "healthy": {
      return "up";
    }
    case "degraded": {
      return "degraded";
    }
    case "unhealthy": {
      return "down";
    }
    default: {
      return "nodata";
    }
  }
}

/**
 * The word for a check's (or system's) CURRENT status: a state, so it reads
 * like every other status on the platform (`STATUS_WORD`: Up / Degraded /
 * Down).
 */
export function checkStatusWord({
  status,
}: {
  status: HealthCheckStatus;
}): string {
  return STATUS_WORD[statusToKind({ status })];
}

const RUN_STATUS_VERDICT: Readonly<Record<HealthCheckStatus, ResultVerdict>> = {
  healthy: "passed",
  degraded: "degraded",
  unhealthy: "failed",
};

/**
 * The word for ONE RUN's stored status: an event, so it reads as a verdict
 * (`RESULT_VERDICT_WORD`: Passed / Degraded / Failed), the same words the run
 * detail uses (UX re-check M1: one run read "Unhealthy", "Failed" and "Down"
 * on three pages).
 */
export function runStatusWord({
  status,
}: {
  status: HealthCheckStatus;
}): string {
  return RESULT_VERDICT_WORD[RUN_STATUS_VERDICT[status]];
}

/**
 * Status kind for a configuration's run state on the config list: an active
 * check reads `up`, a paused one reads `nodata` (dormant, not failing).
 */
export function pausedToKind({ paused }: { paused: boolean }): HealthDisplayKind {
  return paused ? "nodata" : "up";
}

/**
 * Count of healthy entries in a recent-status history. Used to lead the
 * system-overview row with an "N/M healthy" figure.
 */
export function countHealthy({
  history,
}: {
  history: HealthCheckStatus[];
}): number {
  return history.filter((status) => status === "healthy").length;
}

/** A timeline bucket's per-status run tallies (the chart's source counts). */
export interface BucketCounts {
  healthyCount: number;
  runCount: number;
  avgLatencyMs?: number;
}

/**
 * Healthy percentage across the already-loaded timeline buckets, rounded to a
 * whole number for the drawer's hero figure. The percentage is healthy runs
 * over total runs (`runCount`), so empty windows contribute nothing and do not
 * dilute the figure. Returns `null` when there is nothing to measure.
 */
export function bucketHealthyPercent({
  buckets,
}: {
  buckets: BucketCounts[];
}): number | null {
  let total = 0;
  let healthy = 0;
  for (const bucket of buckets) {
    total += bucket.runCount;
    healthy += bucket.healthyCount;
  }
  if (total === 0) return null;
  return Math.round((healthy / total) * 100);
}

/**
 * Run-weighted average execution duration (ms) across the loaded buckets,
 * rounded to a whole millisecond for the latency panel's hero figure. Buckets
 * without a recorded `avgLatencyMs` (no measured runs) contribute nothing.
 * Returns `null` when no bucket carries a latency.
 */
export function bucketAvgLatencyMs({
  buckets,
}: {
  buckets: BucketCounts[];
}): number | null {
  let weighted = 0;
  let total = 0;
  for (const bucket of buckets) {
    if (bucket.avgLatencyMs === undefined) continue;
    const runs = bucket.runCount > 0 ? bucket.runCount : 1;
    weighted += bucket.avgLatencyMs * runs;
    total += runs;
  }
  if (total === 0) return null;
  return Math.round(weighted / total);
}

/** A timeline bucket's full per-status tallies plus its time span. */
export interface TimelineBucket {
  bucketStart: string | Date;
  bucketEnd: string | Date;
  healthyCount: number;
  degradedCount: number;
  unhealthyCount: number;
}

/**
 * Map aggregated healthcheck buckets onto the chart kit's stacked-timeline
 * shape: healthy → success, degraded → warning, unhealthy → danger, with millisecond
 * epoch bucket bounds.
 */
export function bucketsToStacked({
  buckets,
}: {
  buckets: TimelineBucket[];
}): StackedBucket[] {
  return buckets.map((bucket) => ({
    start: new Date(bucket.bucketStart).getTime(),
    end: new Date(bucket.bucketEnd).getTime(),
    counts: {
      success: bucket.healthyCount,
      warning: bucket.degradedCount,
      danger: bucket.unhealthyCount,
    },
  }));
}

/** Status-word colour and row accent rule of one status kind. */
export interface KindClasses {
  /** Text colour of the status word (Porcelain `-text` token). */
  pill: string;
  /** Left rule of a row or card: a neutral hairline (no coloured stripes). */
  accent: string;
}

const kindClasses = (
  kind: "up" | "degraded" | "down" | "nodata",
): KindClasses => ({
  pill: statusKindStyles[kind].text,
  accent: "bg-border",
});

/**
 * Per-kind classes, derived from the Porcelain status tokens
 * (`statusKindStyles`) rather than a private copy so the healthcheck surfaces
 * cannot drift from the rest of the app.
 */
export const kindStyles: Record<HealthDisplayKind, KindClasses> = {
  up: kindClasses("up"),
  degraded: kindClasses("degraded"),
  down: kindClasses("down"),
  nodata: kindClasses("nodata"),
};
