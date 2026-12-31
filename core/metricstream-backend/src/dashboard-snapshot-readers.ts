import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend-api";
import { pickGrain } from "@checkstack/common";
import {
  MetricstreamApi,
  buildMetricFrames,
  metricstreamAccess,
  metricstreamResourceTypes,
  metricReadSeries,
  planMetricRead,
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

    const plan = planMetricRead({
      query,
      from: timeRange.from,
      to: timeRange.to,
      grain: pickGrain({ range: timeRange }),
    });
    if (plan === undefined) return { status: "ok", frames: [] };
    const { results, seriesLimit } = await (async () => {
      if (plan.kind === "single") {
        const data = await client.getMetricBuckets(plan.input);
        return { results: metricReadSeries({ plan, data }), seriesLimit: data.seriesLimit };
      }
      const data = await client.getMetricBucketsByLabel(plan.input);
      return { results: metricReadSeries({ plan, data }), seriesLimit: data.seriesLimit };
    })();
    return {
      status: "ok",
      frames: buildMetricFrames({
        results,
        seriesLimit,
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
