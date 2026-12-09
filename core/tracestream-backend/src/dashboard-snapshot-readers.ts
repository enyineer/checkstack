import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
import { pickGrain } from "@checkstack/common";
import {
  TRACES_MAX_LIMIT,
  TRACE_WALL_SUMMARY_LABEL,
  TracestreamApi,
  opBucketsToFrame,
  tracesDataSourceSpec,
  tracesToWallSummaryFrame,
  tracestreamAccess,
  tracestreamResourceTypes,
  type TracesQuery,
} from "@checkstack/tracestream-common";

/**
 * Wall-screen snapshot reader of the `tracestream.traces` dashboard data
 * source (see `dashboardSnapshotExtensionPoint`).
 *
 * SUMMARY ONLY. An anonymous wall screen never receives a trace id, a span
 * attribute or a span event:
 *
 * - `throughput`, `errors`, `errorRate`, `latency`: already aggregates
 *   (`getOpBuckets`), served exactly as the signed-in panel draws them.
 * - `traces` (a list of trace ids): the recent traces grouped by service and
 *   operation with counts, error counts and durations
 *   (`tracesToWallSummaryFrame`), labelled as a summary.
 *
 * Access: the stream id is gated with the creator's global
 * `tracestream.stream.read` rule or a team grant on that stream BEFORE any
 * read; the reads then use the trusted service client.
 */
export const tracesSnapshotReader: DashboardSnapshotReader<TracesQuery> = {
  dataSourceId: tracesDataSourceSpec.dataSourceId,
  async read({ query, timeRange, gate, rpcClient }) {
    if (!query.streamId) return { status: "ok", frames: [] };
    const allowed = await gate({
      accessRule: tracestreamAccess.read,
      resourceType: tracestreamResourceTypes.stream,
      ids: [query.streamId],
    });
    if (!allowed.includes(query.streamId)) return { status: "restricted" };

    const client = rpcClient.forPlugin(TracestreamApi);
    const selection = {
      ...(query.serviceName ? { serviceName: query.serviceName } : {}),
      ...(query.spanName ? { spanName: query.spanName } : {}),
    };

    if (query.mode === "traces") {
      // The list is read only to be aggregated here; no trace leaves it.
      const result = await client.searchTraces({
        streamId: query.streamId,
        from: timeRange.from,
        to: timeRange.to,
        limit: TRACES_MAX_LIMIT,
        ...selection,
        ...(query.onlyErrors ? { status: "error" as const } : {}),
      });
      return {
        status: "ok",
        frames: [
          tracesToWallSummaryFrame({
            traces: result.traces,
            limit: query.limit,
          }),
        ],
        summary: TRACE_WALL_SUMMARY_LABEL,
      };
    }

    const result = await client.getOpBuckets({
      streamId: query.streamId,
      from: timeRange.from,
      to: timeRange.to,
      grain: pickGrain({ range: timeRange }),
      ...selection,
    });
    return {
      status: "ok",
      frames: [
        opBucketsToFrame({
          buckets: result.buckets,
          grain: result.grain,
          mode: query.mode,
        }),
      ],
    };
  },
};
