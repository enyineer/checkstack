import { pickGrain } from "@checkstack/common";
import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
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

/**
 * Runs a `logstream.logs` query as the viewing user. Every mode's procedure
 * is declared unconditionally (stable hook order) and only the active mode's
 * queries are enabled.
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

  const events = client.searchEvents.useQuery(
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

  const severity = client.getSeverityBuckets.useQuery(
    { streamId, from, to, grain },
    { enabled: active && mode === "volume", placeholderData: keepPreviousData },
  );

  const patternBuckets = client.getPatternBuckets.useQuery(
    { streamId, from, to, grain },
    {
      enabled: active && mode === "patterns",
      placeholderData: keepPreviousData,
    },
  );

  const patterns = client.listPatterns.useQuery(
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

  const frames = useMemo((): DataFrame[] => {
    if (!active) return [];
    switch (mode) {
      case "events": {
        return events.data
          ? [eventsToLogsFrame({ events: events.data.events })]
          : [];
      }
      case "volume": {
        return severity.data
          ? [
              severityBucketsToFrame({
                points: severity.data.points,
                bands: severityBands,
              }),
            ]
          : [];
      }
      case "patterns": {
        return patternBuckets.data
          ? [
              patternBucketsToFrame({
                points: patternBuckets.data.points,
                patterns: patterns.data ?? [],
                bands: severityBands,
              }),
            ]
          : [];
      }
    }
  }, [
    active,
    mode,
    events.data,
    severity.data,
    patternBuckets.data,
    patterns.data,
    severityBands,
  ]);

  if (!active) return { frames: [], isLoading: false, error: null };

  switch (mode) {
    case "events": {
      return {
        frames,
        isLoading: events.isLoading,
        error: events.error?.message ?? null,
      };
    }
    case "volume": {
      return {
        frames,
        isLoading: severity.isLoading,
        error: severity.error?.message ?? null,
      };
    }
    case "patterns": {
      return {
        frames,
        isLoading: patternBuckets.isLoading,
        error: patternBuckets.error?.message ?? patterns.error?.message ?? null,
      };
    }
  }
}
