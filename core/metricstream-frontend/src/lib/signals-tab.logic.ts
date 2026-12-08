import { buildExploreQueryHref } from "@checkstack/dashboards-common";
import type { StreamMetricName } from "@checkstack/metricstream-common";
import type {
  SignalsFilters,
  SignalsTabCount,
  StreamScopeInput,
} from "@checkstack/telemetry-common";

/** Filter keys the Metrics tab honours. */
export const METRICS_SIGNALS_FILTERS = [
  "system",
  "stream",
  "metric",
  "q",
] as const;

/** Max per-stream charts drawn for one selected metric. */
export const MAX_METRIC_CHARTS = 4;

/** The stream scope of the multi-stream reads (explicit streams win). */
export function toMetricStreamScope({
  filters,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
}): StreamScopeInput {
  const scope: StreamScopeInput = {};
  if (filters.stream.length > 0) scope.streamIds = filters.stream;
  if (filters.system.length > 0) scope.systemIds = filters.system;
  return scope;
}

/** One row of the metric list: a metric name and the streams that carry it. */
export interface MetricNameGroup {
  name: string;
  type: StreamMetricName["type"];
  unit: string | null;
  help: string | null;
  seriesCount: number;
  streamIds: string[];
}

/** Fold per-(stream, metric) entries into one row per metric name. */
export function groupMetricNames({
  names,
}: {
  names: readonly StreamMetricName[];
}): MetricNameGroup[] {
  const byName = new Map<string, MetricNameGroup>();
  for (const entry of names) {
    const group = byName.get(entry.name);
    if (group) {
      group.seriesCount += entry.seriesCount;
      if (!group.streamIds.includes(entry.streamId)) {
        group.streamIds.push(entry.streamId);
      }
      continue;
    }
    byName.set(entry.name, {
      name: entry.name,
      type: entry.type,
      unit: entry.unit,
      help: entry.help,
      seriesCount: entry.seriesCount,
      streamIds: [entry.streamId],
    });
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** Aggregation that reads a metric correctly: counters as a rate, gauges as avg. */
export function defaultAggregation({
  type,
}: {
  type: StreamMetricName["type"];
}): "rate" | "avg" {
  return type === "counter" ? "rate" : "avg";
}

/**
 * "Open as query" for the Metrics tab: a `metricstream.metric` query, offered
 * when the selected metric lives on exactly one stream in scope.
 */
export function metricsOpenAsQueryHref({
  filters,
  group,
}: {
  filters: SignalsFilters;
  group: MetricNameGroup | undefined;
}): string | undefined {
  if (!group || group.streamIds.length !== 1) return undefined;
  const [streamId] = group.streamIds;
  if (!streamId) return undefined;
  return buildExploreQueryHref({
    dataSourceId: "metricstream.metric",
    query: {
      streamId,
      metricName: group.name,
      labelFilters: [],
      aggregation: defaultAggregation({ type: group.type }),
      groupBy: "",
    },
    ...(filters.system.length === 1 ? { systemId: filters.system[0] } : {}),
  });
}

/**
 * The count on the Signals "Metrics" tab, from the stream summaries
 * (one batched read): streams readable, and how many dropped series at their cardinality cap.
 */
export function metricsTabCount({
  summaries,
}: {
  summaries: ReadonlyArray<{ droppedSeriesCount: number }>;
}): SignalsTabCount {
  return {
    total: summaries.length,
    problems: summaries.filter((summary) => summary.droppedSeriesCount > 0).length,
  };
}
