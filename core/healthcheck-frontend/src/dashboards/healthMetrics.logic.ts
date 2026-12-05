import type {
  DashboardUnit,
  TimeSeries,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";
import type {
  AggregatedBucketBase,
  HealthMetric,
  HealthMetricsQuery,
} from "@checkstack/healthcheck-common";

/**
 * Pure mapping for the `healthcheck.metrics` dashboard data source:
 * `getAggregatedHistory` buckets -> one timeseries frame.
 */

export {
  HEALTH_METRICS,
  HealthMetricSchema,
  HealthMetricsQuerySchema,
  type HealthMetric,
  type HealthMetricsQuery,
} from "@checkstack/healthcheck-common";

export const HEALTH_METRIC_LABELS: Record<HealthMetric, string> = {
  latencyAvg: "Latency (avg)",
  latencyP95: "Latency (p95)",
  latencyMax: "Latency (max)",
  latencyMin: "Latency (min)",
  successRate: "Success rate",
  runCount: "Run count",
  failures: "Failures",
};

/** The subset of a bucket the mapping reads. */
export type MetricBucket = Pick<
  AggregatedBucketBase,
  | "runCount"
  | "unhealthyCount"
  | "successRate"
  | "avgLatencyMs"
  | "minLatencyMs"
  | "maxLatencyMs"
  | "p95LatencyMs"
> & { bucketStart: Date | string };

export function metricUnit({ metric }: { metric: HealthMetric }): DashboardUnit {
  switch (metric) {
    case "latencyAvg":
    case "latencyP95":
    case "latencyMax":
    case "latencyMin": {
      return "ms";
    }
    case "successRate": {
      return "percent";
    }
    default: {
      return "count";
    }
  }
}

/**
 * One bucket's value for a metric. `successRate` arrives as a 0..1 ratio and
 * is scaled to 0..100. Empty buckets (no runs) yield `null` for rate and
 * latency metrics - the backend reports `successRate: 0` there, which would
 * otherwise read as a total outage.
 */
export function bucketValue({
  bucket,
  metric,
}: {
  bucket: MetricBucket;
  metric: HealthMetric;
}): number | null {
  switch (metric) {
    case "runCount": {
      return bucket.runCount;
    }
    case "failures": {
      return bucket.unhealthyCount;
    }
    case "successRate": {
      return bucket.runCount > 0 ? bucket.successRate * 100 : null;
    }
    case "latencyAvg": {
      return bucket.avgLatencyMs ?? null;
    }
    case "latencyP95": {
      return bucket.p95LatencyMs ?? null;
    }
    case "latencyMax": {
      return bucket.maxLatencyMs ?? null;
    }
    case "latencyMin": {
      return bucket.minLatencyMs ?? null;
    }
  }
}

export interface CheckBuckets {
  configurationId: string;
  name: string;
  buckets: MetricBucket[];
}

/** One series per check, points sorted by time. */
export function checkToSeries({
  check,
  metric,
}: {
  check: CheckBuckets;
  metric: HealthMetric;
}): TimeSeries {
  const points = check.buckets
    .map((bucket) => ({
      t: new Date(bucket.bucketStart).getTime(),
      v: bucketValue({ bucket, metric }),
    }))
    .filter((p) => Number.isFinite(p.t))
    .toSorted((a, b) => a.t - b.t);
  return {
    id: check.configurationId,
    name: check.name,
    unit: metricUnit({ metric }),
    points,
  };
}

/** Merge the fan-out results into one timeseries frame. */
export function buildMetricsFrame({
  checks,
  metric,
}: {
  checks: CheckBuckets[];
  metric: HealthMetric;
}): TimeSeriesFrame {
  return {
    kind: "timeseries",
    series: checks.map((check) => checkToSeries({ check, metric })),
  };
}

export interface CheckRef {
  id: string;
  name: string;
}

/**
 * Which checks a query targets: all of the system's checks for "", else the
 * single selected one (named from the list when known, else by its id).
 */
export function resolveTargetChecks({
  configurationId,
  configurations,
}: {
  configurationId: string;
  configurations: CheckRef[];
}): CheckRef[] {
  if (configurationId === "") {
    return configurations.map((c) => ({ id: c.id, name: c.name }));
  }
  const match = configurations.find((c) => c.id === configurationId);
  return [{ id: configurationId, name: match?.name ?? configurationId }];
}

/** `targetPoints` accepted by `getAggregatedHistory` is 10..2000. */
export function clampTargetPoints({
  maxDataPoints,
}: {
  maxDataPoints: number;
}): number {
  if (!Number.isFinite(maxDataPoints)) return 500;
  return Math.min(2000, Math.max(10, Math.round(maxDataPoints)));
}

export function describeMetricsQuery({
  query,
}: {
  query: HealthMetricsQuery;
}): string {
  const target = query.configurationId === "" ? "All checks" : "1 check";
  return `${HEALTH_METRIC_LABELS[query.metric]} - ${target}`;
}
