import { NO_VALUE } from "@checkstack/ui";
import type { StatusKind } from "@checkstack/common";
import type { HeartbeatBucket } from "@checkstack/ui";

/** Ticks per strip in the hub's "last 24 hours" card (mockup: 96 x 15 min). */
export const HEARTBEAT_BUCKETS = 96;

/** The slice of `RunStats` the strip needs (structurally assignable). */
export interface HeartbeatStats {
  window: { start: string; end: string };
  bucketIntervalSeconds: number;
  total: { runCount: number; uptimePct: number };
  buckets: ReadonlyArray<{
    start: string;
    runCount: number;
    healthy: number;
    degraded: number;
    unhealthy: number;
  }>;
}

/** A maintenance window as the strip needs it. */
export interface HeartbeatWindow {
  startAt: Date;
  endAt: Date;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Status of one bucket from its run counts: any failure = down, else degraded, else up. */
export function heartbeatStatus({
  runCount,
  degraded,
  unhealthy,
}: {
  runCount: number;
  degraded: number;
  unhealthy: number;
}): StatusKind {
  if (runCount === 0) return "nodata";
  if (unhealthy > 0) return "down";
  if (degraded > 0) return "degraded";
  return "up";
}

function bucketLabel({
  runCount,
  degraded,
  unhealthy,
}: {
  runCount: number;
  degraded: number;
  unhealthy: number;
}): string | undefined {
  if (runCount === 0) return undefined;
  const parts = [plural(runCount, "run", "runs")];
  if (unhealthy > 0) parts.push(`${unhealthy} failed`);
  if (degraded > 0) parts.push(`${degraded} degraded`);
  return parts.join(", ");
}

/**
 * Expand the API's sparse bucket list (empty buckets are omitted) into exactly
 * `count` buckets over `[start, end]`, oldest first. A bucket that overlaps a
 * maintenance window is `maintenance` (drawn hatched) whatever its runs say.
 * Without stats every bucket is `nodata`. Pure.
 */
export function buildHeartbeatBuckets({
  stats,
  start,
  end,
  count = HEARTBEAT_BUCKETS,
  maintenance = [],
}: {
  stats: HeartbeatStats | undefined;
  start: Date;
  end: Date;
  count?: number;
  maintenance?: ReadonlyArray<HeartbeatWindow>;
}): HeartbeatBucket[] {
  const startMs = (stats ? new Date(stats.window.start) : start).getTime();
  const rangeMs = Math.max(1, end.getTime() - startMs);
  const intervalMs = stats
    ? Math.max(1000, stats.bucketIntervalSeconds * 1000)
    : Math.max(1000, Math.ceil(rangeMs / count));

  const counts = new Map<number, HeartbeatStats["buckets"][number]>();
  for (const bucket of stats?.buckets ?? []) {
    const index = Math.floor((new Date(bucket.start).getTime() - startMs) / intervalMs);
    if (index >= 0 && index < count) counts.set(index, bucket);
  }

  return Array.from({ length: count }, (_, index) => {
    const from = new Date(startMs + index * intervalMs);
    const to = new Date(Math.min(end.getTime(), startMs + (index + 1) * intervalMs));
    const bucket = counts.get(index);
    const inMaintenance = maintenance.some(
      (window) =>
        window.startAt.getTime() < to.getTime() &&
        window.endAt.getTime() > from.getTime(),
    );
    const base = bucket
      ? heartbeatStatus(bucket)
      : ("nodata" satisfies StatusKind);
    return {
      status: inMaintenance ? "maintenance" : base,
      start: from,
      end: to,
      label: inMaintenance ? "Maintenance" : bucket ? bucketLabel(bucket) : undefined,
    };
  });
}

/** "99.9%" for the row's right-aligned uptime; null (no runs) shows a hyphen. */
export function formatUptime({
  stats,
}: {
  stats: Pick<HeartbeatStats, "total"> | undefined;
}): string {
  if (!stats || stats.total.runCount === 0) return NO_VALUE;
  const value = stats.total.uptimePct;
  // 100 and 0 print without decimals; everything else keeps one.
  return `${value === 100 || value === 0 ? value : value.toFixed(1)}%`;
}
