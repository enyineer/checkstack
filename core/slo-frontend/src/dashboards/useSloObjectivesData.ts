import { useCallback, useMemo } from "react";
import {
  keepPreviousData,
  useQueries,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
import type {
  DataFrame,
  DataSourceQueryResult,
  DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import { SloApi } from "../api";
import {
  buildSloSeriesFrame,
  buildSloStatusFrame,
  filterObjectives,
  objectiveLabel,
  snapshotRangeStart,
  type SloObjectivesQuery,
  type SnapshotPoint,
} from "@checkstack/slo-common";

interface SnapshotsResult {
  snapshots: SnapshotPoint[];
}

/**
 * Runs a `slo.objectives` query. "status" maps the current objective statuses
 * to a table; "availability"/"budget" fan out one `getDailySnapshots` call per
 * objective (via `useQueries`) and merge them into one timeseries frame.
 */
export function useSloObjectivesData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<SloObjectivesQuery>): DataSourceQueryResult {
  const client = usePluginClient(SloApi);
  const { systemId, timeRange } = context;
  const active = enabled && systemId !== "";
  const { mode, objectiveId } = query;
  const refreshMs = timeRange.to.getTime();

  // The objective list (with live status). The refresh tick is part of the
  // key so the status table refetches on dashboard auto-refresh.
  const objectivesQuery = useQuery({
    queryKey: [
      ["slo"],
      "dashboards",
      "objectivesForSystem",
      { systemId, refreshMs: mode === "status" ? refreshMs : null },
    ],
    queryFn: () => client.getObjectivesForSystem.call({ systemId }),
    enabled: active,
    placeholderData: keepPreviousData,
  });

  const items = useMemo(
    () =>
      filterObjectives({ items: objectivesQuery.data ?? [], objectiveId }),
    [objectivesQuery.data, objectiveId],
  );

  const startMs = snapshotRangeStart({ from: timeRange.from }).getTime();
  const endMs = refreshMs;
  const seriesMode = mode === "status" ? null : mode;

  const combine = useCallback(
    (results: Array<UseQueryResult<SnapshotsResult>>) => {
      const frame = seriesMode
        ? buildSloSeriesFrame({
            mode: seriesMode,
            objectives: items.map((item, i) => ({
              objectiveId: item.objective.id,
              name: objectiveLabel(item.objective),
              snapshots: results[i]?.data?.snapshots ?? [],
            })),
          })
        : null;
      return {
        frame,
        isLoading: results.some((r) => r.isLoading),
        error: results.find((r) => r.error)?.error?.message ?? null,
      };
    },
    [items, seriesMode],
  );

  const snapshots = useQueries({
    queries: (seriesMode ? items : []).map((item) => {
      const input = {
        objectiveId: item.objective.id,
        startDate: new Date(startMs),
        endDate: new Date(endMs),
      };
      return {
        // Under the plugin's `[["slo"]]` prefix, so its mutation
        // invalidation also refreshes dashboard panels.
        queryKey: [
          ["slo"],
          "dashboards",
          "dailySnapshots",
          { objectiveId: item.objective.id, startMs, endMs },
        ],
        queryFn: () => client.getDailySnapshots.call(input),
        enabled: active,
        placeholderData: keepPreviousData,
      };
    }),
    combine,
  });

  const frames = useMemo<DataFrame[]>(() => {
    if (snapshots.frame) return [snapshots.frame];
    if (mode === "status" && objectivesQuery.data) {
      return [buildSloStatusFrame({ items })];
    }
    return [];
  }, [snapshots.frame, mode, objectivesQuery.data, items]);

  return {
    frames,
    isLoading: objectivesQuery.isLoading || snapshots.isLoading,
    error: objectivesQuery.error?.message ?? snapshots.error,
  };
}
