import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
import { pickGrain } from "@checkstack/common";
import {
  LogstreamApi,
  buildLogsWallSummary,
  logsDataSourceSpec,
  logstreamAccess,
  logstreamResourceTypes,
  type LogsQuery,
} from "@checkstack/logstream-common";

/**
 * Wall-screen snapshot reader of the `logstream.logs` dashboard data source
 * (see `dashboardSnapshotExtensionPoint`).
 *
 * SUMMARY ONLY. An anonymous wall screen never receives a log line, an
 * attribute, a trace id or a pattern's text: log content can carry anything an
 * application printed. This reader therefore never calls `searchEvents` or
 * `listPatterns`; it reads the aggregate endpoints only (`getSeverityBuckets`,
 * `getPatternBuckets`) and `buildLogsWallSummary` turns them into count series:
 *
 * - `volume`: the severity volume, as the signed-in panel draws it.
 * - `events` (a table of log lines): the severity volume, labelled as a summary.
 * - `patterns`: the busiest patterns ranked `Pattern 1..N`, without their text.
 *
 * Access: the stream id is gated with the creator's global
 * `logstream.stream.read` rule or a team grant on that stream BEFORE any read;
 * the reads then use the trusted service client.
 */
export const logsSnapshotReader: DashboardSnapshotReader<LogsQuery> = {
  dataSourceId: logsDataSourceSpec.dataSourceId,
  async read({ query, timeRange, gate, rpcClient }) {
    if (!query.streamId) return { status: "ok", frames: [] };
    const allowed = await gate({
      accessRule: logstreamAccess.read,
      resourceType: logstreamResourceTypes.stream,
      ids: [query.streamId],
    });
    if (!allowed.includes(query.streamId)) return { status: "restricted" };

    const client = rpcClient.forPlugin(LogstreamApi);
    const range = {
      streamId: query.streamId,
      from: timeRange.from,
      to: timeRange.to,
      grain: pickGrain({ range: timeRange }),
    };
    const [severity, patterns] = await Promise.all([
      query.mode === "patterns"
        ? undefined
        : client.getSeverityBuckets(range),
      query.mode === "patterns" ? client.getPatternBuckets(range) : undefined,
    ]);
    const summary = buildLogsWallSummary({
      query,
      severityPoints: severity?.points ?? [],
      patternPoints: patterns?.points ?? [],
    });
    return {
      status: "ok",
      frames: summary.frames,
      ...(summary.summary ? { summary: summary.summary } : {}),
    };
  },
};
