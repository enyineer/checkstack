import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mergeReads,
  readyData,
  staticRead,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  type DataFrame,
  type DataSourceQueryResult,
  type DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  MetricstreamApi,
  buildMetricFrames,
  metricReadSeries,
  planMetricRead,
  type MetricQuery,
} from "@checkstack/metricstream-common";

const IDLE = staticRead<DataFrame[]>({ state: "idle" });

/**
 * Query runner of the `metricstream.metric` data source. Resolves the metric's
 * type/unit (for rate semantics + units) and reads its buckets, split by the
 * group-by label on the server when there is one. All mapping lives in
 * `metric-frames.ts`. The result is ONE read merged from both, so a failed or
 * denied read reaches the panel as such, never as "no data".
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

  // Planning is cheap; `query` is re-parsed per render so it is not memoized.
  const plan = planMetricRead({
    query,
    from,
    to,
    grain: pickGrain({ range: context.timeRange }),
  });
  const single = plan?.kind === "single" ? plan : undefined;
  const byLabel = plan?.kind === "byLabel" ? plan : undefined;
  // A time-range change keeps the previous buckets on screen while it loads.
  const singleRead = client.getMetricBuckets.useGatedQuery(
    single?.input ?? idleInput({ query, from, to }),
    { enabled: ready && single !== undefined, placeholderData: keepPreviousData },
  );
  const byLabelRead = client.getMetricBucketsByLabel.useGatedQuery(
    byLabel?.input ?? { ...idleInput({ query, from, to }), groupBy: query.groupBy },
    { enabled: ready && byLabel !== undefined, placeholderData: keepPreviousData },
  );
  const singleData = readyData(singleRead);
  const byLabelData = readyData(byLabelRead);

  const { aggregation, metricName } = query;
  const type = info?.type ?? null;
  const counterKind = info?.counterKind ?? null;
  const unit = info?.unit ?? null;
  // The plan as a primitive, so the memo survives the per-render object.
  const planKey = JSON.stringify(plan);
  const frames = useMemo(
    () =>
      buildMetricFrames({
        results: [
          ...(single ? metricReadSeries({ plan: single, data: singleData }) : []),
          ...(byLabel ? metricReadSeries({ plan: byLabel, data: byLabelData }) : []),
        ],
        seriesLimit: (single ? singleData : byLabelData)?.seriesLimit,
        aggregation,
        kind: { type, counterKind },
        unit,
        metricName,
        from,
        to,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `planKey` stands for the plans
    [planKey, singleData, byLabelData, aggregation, type, counterKind, unit, metricName, from, to],
  );

  if (!ready) return IDLE;

  // Both must be ready: a failed one is the panel's error, not a missing line.
  const reads: GatedRead<unknown>[] = [metricInfo, single ? singleRead : byLabelRead];
  return mergeReads<unknown, DataFrame[]>({ reads, combine: () => frames });
}

/** The input of a read that is not enabled: never sent, only typed. */
function idleInput({
  query,
  from,
  to,
}: {
  query: MetricQuery;
  from: Date;
  to: Date;
}) {
  return { streamId: query.streamId, metricName: query.metricName, from, to };
}
