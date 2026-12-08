import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
import { pickGrain } from "@checkstack/common";
import {
  MAX_GROUP_BY_VALUES,
  MetricstreamApi,
  buildMetricFrames,
  metricDataSourceSpec,
  metricstreamAccess,
  metricstreamResourceTypes,
  pinnedGroupValue,
  planMetricSeries,
  resolveGroupValues,
  type MetricQuery,
} from "@checkstack/metricstream-common";

/**
 * Wall-screen snapshot reader of the `metricstream.metric` dashboard data
 * source (see `dashboardSnapshotExtensionPoint`). It reuses the planning and
 * frame mapping the frontend uses, so a wall panel and a signed-in panel draw
 * the same thing.
 *
 * Access: the stream id the query names is gated with the creator's global
 * `metricstream.stream.read` rule or a team grant on that stream BEFORE any
 * read; the reads then use the trusted service client.
 */
export const metricSnapshotReader: DashboardSnapshotReader<MetricQuery> = {
  dataSourceId: metricDataSourceSpec.dataSourceId,
  async read({ query, timeRange, gate, rpcClient }) {
    if (!query.streamId || !query.metricName) {
      return { status: "ok", frames: [] };
    }
    const allowed = await gate({
      accessRule: metricstreamAccess.read,
      resourceType: metricstreamResourceTypes.stream,
      ids: [query.streamId],
    });
    if (!allowed.includes(query.streamId)) return { status: "restricted" };

    const client = rpcClient.forPlugin(MetricstreamApi);
    const info = await client.listMetricNames({
      streamId: query.streamId,
      query: query.metricName,
      limit: 50,
    });
    const metric = info.names.find((n) => n.name === query.metricName);

    const pinned = pinnedGroupValue({ query });
    const labelValues =
      query.groupBy && pinned === undefined
        ? await client.listLabelValues({
            streamId: query.streamId,
            metricName: query.metricName,
            key: query.groupBy,
            limit: MAX_GROUP_BY_VALUES,
          })
        : undefined;

    const plans = planMetricSeries({
      query,
      groupValues: resolveGroupValues({
        query,
        labelValues: labelValues?.values,
      }),
      from: timeRange.from,
      to: timeRange.to,
      grain: pickGrain({ range: timeRange }),
    });
    const data = await Promise.all(
      plans.map((plan) => client.getMetricBuckets(plan.input)),
    );
    return {
      status: "ok",
      frames: buildMetricFrames({
        results: plans.map((plan, index) => ({
          id: plan.id,
          name: plan.name,
          data: data[index],
        })),
        aggregation: query.aggregation,
        kind: {
          type: metric?.type ?? null,
          counterKind: metric?.counterKind ?? null,
        },
        unit: metric?.unit ?? null,
        metricName: query.metricName,
        from: timeRange.from,
        to: timeRange.to,
      }),
    };
  },
};
