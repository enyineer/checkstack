import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mapRead,
  mergeReads,
  readyData,
  staticRead,
  usePluginClient,
} from "@checkstack/frontend-api";
import { LogstreamApi } from "@checkstack/logstream-common";
import {
  type DataFrame,
  type DataSourceQueryResult,
  type DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  eventsToLogsFrame,
  patternBucketsToFrame,
  severityBucketsToFrame,
  type LogsQuery,
} from "./logs-data-source.logic";

/** Pattern names are looked up from up to this many patterns (by volume). */
const PATTERN_NAME_LOOKUP_LIMIT = 500;

const IDLE = staticRead<DataFrame[]>({ state: "idle" });

/**
 * Runs a `logstream.logs` query as the viewing user. Every mode's procedure
 * is declared unconditionally (stable hook order) and only the active mode's
 * queries are enabled. The result is the active mode's read mapped to frames,
 * so a failed or denied read reaches the panel as such, never as "no data".
 */
export function useLogsQueryData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<LogsQuery>): DataSourceQueryResult {
  const client = usePluginClient(LogstreamApi);
  const { streamId, mode, text, severityBands, limit } = query;
  const { from, to } = context.timeRange;
  const active = enabled && streamId.length > 0;
  const grain = pickGrain({ range: context.timeRange });

  const events = client.searchEvents.useGatedQuery(
    {
      streamId,
      from,
      to,
      limit,
      ...(text.trim() ? { text: text.trim() } : {}),
      ...(severityBands.length > 0 ? { severityBands } : {}),
    },
    { enabled: active && mode === "events", placeholderData: keepPreviousData },
  );

  const severity = client.getSeverityBuckets.useGatedQuery(
    { streamId, from, to, grain },
    { enabled: active && mode === "volume", placeholderData: keepPreviousData },
  );

  const patternBuckets = client.getPatternBuckets.useGatedQuery(
    { streamId, from, to, grain },
    {
      enabled: active && mode === "patterns",
      placeholderData: keepPreviousData,
    },
  );

  const patterns = client.listPatterns.useGatedQuery(
    {
      streamId,
      limit: PATTERN_NAME_LOOKUP_LIMIT,
      includeHidden: true,
      orderBy: "totalCount",
    },
    {
      enabled: active && mode === "patterns",
      placeholderData: keepPreviousData,
    },
  );

  const eventsData = readyData(events);
  const severityData = readyData(severity);
  const bucketsData = readyData(patternBuckets);
  const patternsData = readyData(patterns);

  // Frames are memoized on the loaded data so panels see a stable array.
  const eventFrames = useMemo(
    (): DataFrame[] =>
      eventsData ? [eventsToLogsFrame({ events: eventsData.events, hasMore: eventsData.nextCursor !== null })] : [],
    [eventsData],
  );
  const volumeFrames = useMemo(
    (): DataFrame[] =>
      severityData
        ? [
            severityBucketsToFrame({
              points: severityData.points,
              bands: severityBands,
            }),
          ]
        : [],
    [severityData, severityBands],
  );
  const patternFrames = useMemo(
    (): DataFrame[] =>
      bucketsData && patternsData
        ? [
            patternBucketsToFrame({
              points: bucketsData.points,
              patterns: patternsData,
              bands: severityBands,
            }),
          ]
        : [],
    [bucketsData, patternsData, severityBands],
  );

  if (!active) return IDLE;

  switch (mode) {
    case "events": {
      return mapRead(events, () => eventFrames);
    }
    case "volume": {
      return mapRead(severity, () => volumeFrames);
    }
    case "patterns": {
      // Both the buckets and the pattern names must be read: a failed name
      // lookup is an error, not a chart of unnamed patterns.
      return mergeReads<unknown, DataFrame[]>({
        reads: [patternBuckets, patterns],
        combine: () => patternFrames,
      });
    }
  }
}
