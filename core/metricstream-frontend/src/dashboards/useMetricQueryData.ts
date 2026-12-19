import { pickGrain } from "@checkstack/common";
import { useMemo, useRef } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mergeReads,
  readyData,
  staticRead,
  useGatedQueries,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  MetricstreamApi,
  type GetMetricBucketsResult,
} from "@checkstack/metricstream-common";
import {
  type DataFrame,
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

const IDLE = staticRead<DataFrame[]>({ state: "idle" });

/**
 * The same array instance while its items are the same references, so a memo
 * keyed on it does not rebuild on every render (TanStack keeps each query's
 * `data` reference stable between renders).
 */
function useShallowStableArray<T>(items: T[]): T[] {
  const ref = useRef(items);
  const previous = ref.current;
  if (
    previous.length !== items.length ||
    items.some((item, index) => item !== previous[index])
  ) {
    ref.current = items;
  }
  return ref.current;
}

/**
 * Query runner of the `metricstream.metric` data source. Resolves the metric's
 * type/unit (for rate semantics + units) and, when grouping, the group-by
 * values; then fans out one `getMetricBuckets` read per series. All mapping
 * lives in `metric-data-source.logic.ts`. The result is ONE read merged from
 * all of them, so a failed or denied read reaches the panel as such, never as
 * "no data".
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
  const metricInfo = client.listMetricNames.useGatedQuery(
    { streamId: query.streamId, query: query.metricName, limit: 50 },
    { enabled: ready, placeholderData: keepPreviousData },
  );
  const info = readyData(metricInfo)?.names.find(
    (n) => n.name === query.metricName,
  );

  const pinned = pinnedGroupValue({ query });
  const needsGroupValues = ready && !!query.groupBy && pinned === undefined;
  const labelValues = client.listLabelValues.useGatedQuery(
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
      labelValues: readyData(labelValues)?.values,
    }),
    from,
    to,
    grain: pickGrain({ range: context.timeRange }),
  });

  const bucketReads = useGatedQueries<GetMetricBucketsResult>({
    reads: client.getMetricBuckets.procedure,
    gateInput: { streamId: query.streamId },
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
    })),
    enabled: ready,
    // A time-range change keeps the previous buckets on screen while it loads.
    keepPrevious: true,
  });
  const bucketData = useShallowStableArray(bucketReads.map((read) => readyData(read)));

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
        data: bucketData[i],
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
    bucketData,
    aggregation,
    type,
    counterKind,
    unit,
    metricName,
    from,
    to,
  ]);

  if (!ready) return IDLE;

  // The metric metadata, the group-by values (when grouping) and every bucket
  // read must be ready: a failed one is the panel's error, not a missing line.
  const reads: GatedRead<unknown>[] = [
    metricInfo,
    ...(needsGroupValues ? [labelValues] : []),
    ...bucketReads,
  ];
  return mergeReads<unknown, DataFrame[]>({ reads, combine: () => frames });
}
