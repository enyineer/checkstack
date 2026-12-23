import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mapRead,
  staticRead,
  usePluginClient,
} from "@checkstack/frontend-api";
import { TracestreamApi } from "@checkstack/tracestream-common";
import {
  type DataFrame,
  type DataSourceQueryResult,
  type DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  opBucketsToFrame,
  tracesToTableFrame,
  type TracesQuery,
} from "./traces-data-source.logic";

const IDLE = staticRead<DataFrame[]>({ state: "idle" });

/**
 * Runs a `tracestream.traces` query as the viewing user. Both procedures are
 * declared unconditionally (stable hook order); only the active mode's query
 * is enabled. The result is the active read mapped to frames, so a failed or
 * denied read reaches the panel as such, never as "no data".
 */
export function useTracesQueryData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<TracesQuery>): DataSourceQueryResult {
  const client = usePluginClient(TracestreamApi);
  const { streamId, mode, serviceName, spanName, onlyErrors, limit } = query;
  const { from, to } = context.timeRange;
  const active = enabled && streamId.length > 0;
  const grain = pickGrain({ range: context.timeRange });
  const selection = {
    ...(serviceName ? { serviceName } : {}),
    ...(spanName ? { spanName } : {}),
  };

  const buckets = client.getOpBuckets.useGatedQuery(
    { streamId, from, to, grain, ...selection },
    { enabled: active && mode !== "traces", placeholderData: keepPreviousData },
  );

  const traces = client.searchTraces.useGatedQuery(
    {
      streamId,
      from,
      to,
      limit,
      ...selection,
      ...(onlyErrors ? { status: "error" as const } : {}),
    },
    { enabled: active && mode === "traces", placeholderData: keepPreviousData },
  );

  const bucketsData = buckets.state === "ready" ? buckets.data : undefined;
  const tracesData = traces.state === "ready" ? traces.data : undefined;
  // Frames are memoized on the loaded data so panels see a stable array.
  const bucketMode = mode === "traces" ? null : mode;
  const bucketFrames = useMemo(
    (): DataFrame[] =>
      bucketsData && bucketMode
        ? [
            opBucketsToFrame({
              buckets: bucketsData.buckets,
              grain: bucketsData.grain,
              mode: bucketMode,
            }),
          ]
        : [],
    [bucketsData, bucketMode],
  );
  const traceFrames = useMemo(
    (): DataFrame[] =>
      tracesData ? [
            tracesToTableFrame({
              traces: tracesData.traces,
              hasMore: tracesData.nextCursor !== null,
            }),
          ] : [],
    [tracesData],
  );

  if (!active) return IDLE;
  return mode === "traces"
    ? mapRead(traces, () => traceFrames)
    : mapRead(buckets, () => bucketFrames);
}
