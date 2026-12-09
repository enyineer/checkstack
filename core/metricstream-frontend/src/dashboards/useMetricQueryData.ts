import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import {
  keepPreviousData,
  useQueries,
  type UseQueryResult,
} from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  MetricstreamApi,
  type GetMetricBucketsResult,
} from "@checkstack/metricstream-common";
import {
  type DataSourceQueryResult,
  type DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  MAX_GROUP_BY_VALUES,
  buildMetricFrames,
  pinnedGroupValue,
  planMetricSeries,
  resolveGroupValues,
  type MetricQuery,
} from "@checkstack/metricstream-common";

interface CombinedBuckets {
  data: Array<GetMetricBucketsResult | undefined>;
  isLoading: boolean;
  error: Error | null;
}

/**
 * Module-level (referentially stable) `combine`: react-query only re-runs it
 * when a result changed, so `data` keeps its identity between renders and the
 * frame memo below does not rebuild on every parent render.
 */
function combineBucketResults(
  results: Array<UseQueryResult<GetMetricBucketsResult>>,
): CombinedBuckets {
  return {
    data: results.map((r) => r.data),
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
}

/**
 * Query runner of the `metricstream.metric` data source. Resolves the metric's
 * type/unit (for rate semantics + units) and, when grouping, the group-by
 * values; then fans out one `getMetricBuckets` read per series. All mapping
 * lives in `metric-data-source.logic.ts`.
 */
export function useMetricQueryData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<MetricQuery>): DataSourceQueryResult {
  const client = usePluginClient(MetricstreamApi);
  const ready = enabled && !!query.streamId && !!query.metricName;
  const { from, to } = context.timeRange;

  // Metric metadata (type / counter flavor / unit). The name filter is a
  // substring match, so pick the exact name out of the result.
  const metricInfo = client.listMetricNames.useQuery(
    { streamId: query.streamId, query: query.metricName, limit: 50 },
    { enabled: ready, placeholderData: keepPreviousData },
  );
  const info = metricInfo.data?.names.find((n) => n.name === query.metricName);

  const pinned = pinnedGroupValue({ query });
  const needsGroupValues = ready && !!query.groupBy && pinned === undefined;
  const labelValues = client.listLabelValues.useQuery(
    {
      streamId: query.streamId,
      metricName: query.metricName,
      key: query.groupBy,
      limit: MAX_GROUP_BY_VALUES,
    },
    { enabled: needsGroupValues, placeholderData: keepPreviousData },
  );

  // Planning is cheap; `query` is re-parsed per render so it is not memoized.
  const plans = planMetricSeries({
    query,
    groupValues: resolveGroupValues({
      query,
      labelValues: labelValues.data?.values,
    }),
    from,
    to,
    grain: pickGrain({ range: context.timeRange }),
  });

  const buckets = useQueries({
    queries: plans.map((plan) => ({
      queryKey: [
        ["metricstream"],
        "dashboards",
        "metricBuckets",
        {
          ...plan.input,
          from: plan.input.from.toISOString(),
          to: plan.input.to.toISOString(),
        },
      ] as const,
      queryFn: () => client.getMetricBuckets.call(plan.input),
      enabled: ready,
      placeholderData: keepPreviousData,
    })),
    combine: combineBucketResults,
  });

  const { aggregation, metricName } = query;
  const type = info?.type ?? null;
  const counterKind = info?.counterKind ?? null;
  const unit = info?.unit ?? null;
  // Series identity as a primitive so the memo survives the per-render plans.
  const seriesKey = JSON.stringify(plans.map((p) => [p.id, p.name]));
  const frames = useMemo(() => {
    const series = JSON.parse(seriesKey) as Array<[string, string]>;
    return buildMetricFrames({
      results: series.map(([id, name], i) => ({
        id,
        name,
        data: buckets.data[i],
      })),
      aggregation,
      kind: { type, counterKind },
      unit,
      metricName,
      from,
      to,
    });
  }, [
    seriesKey,
    buckets.data,
    aggregation,
    type,
    counterKind,
    unit,
    metricName,
    from,
    to,
  ]);

  if (!ready) return { frames: [], isLoading: false, error: null };

  const error = metricInfo.error ?? labelValues.error ?? buckets.error;
  const isLoading =
    metricInfo.isLoading ||
    (needsGroupValues && labelValues.isLoading) ||
    buckets.isLoading;

  return { frames, isLoading, error: error?.message ?? null };
}
