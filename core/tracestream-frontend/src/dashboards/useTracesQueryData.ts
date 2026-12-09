import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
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

/**
 * Runs a `tracestream.traces` query as the viewing user. Both procedures are
 * declared unconditionally (stable hook order); only the active mode's query
 * is enabled.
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

  const buckets = client.getOpBuckets.useQuery(
    { streamId, from, to, grain, ...selection },
    { enabled: active && mode !== "traces", placeholderData: keepPreviousData },
  );

  const traces = client.searchTraces.useQuery(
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

  const frames = useMemo((): DataFrame[] => {
    if (!active) return [];
    if (mode === "traces") {
      return traces.data
        ? [tracesToTableFrame({ traces: traces.data.traces })]
        : [];
    }
    return buckets.data
      ? [
          opBucketsToFrame({
            buckets: buckets.data.buckets,
            grain: buckets.data.grain,
            mode,
          }),
        ]
      : [];
  }, [active, mode, buckets.data, traces.data]);

  if (!active) return { frames: [], isLoading: false, error: null };
  const current = mode === "traces" ? traces : buckets;
  return {
    frames,
    isLoading: current.isLoading,
    error: current.error?.message ?? null,
  };
}
