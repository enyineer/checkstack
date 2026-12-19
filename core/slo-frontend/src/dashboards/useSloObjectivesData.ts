import { useMemo } from "react";
import {
  mergeReads,
  useGatedCustomQuery,
  useGatedQueries,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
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
 * objective (via `useGatedQueries`) and merge them into one timeseries frame.
 * Every read is gate-fused: a failed or denied read reaches the panel as
 * such, never as an empty frame list.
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
  const objectivesRead = useGatedCustomQuery({
    reads: client.getObjectivesForSystem.procedure,
    gateInput: { systemId },
    queryKey: [
      ["slo"],
      "dashboards",
      "objectivesForSystem",
      { systemId, refreshMs: mode === "status" ? refreshMs : null },
    ],
    queryFn: () => client.getObjectivesForSystem.call({ systemId }),
    enabled: active,
  });

  const objectives =
    objectivesRead.state === "ready" ? objectivesRead.data : undefined;
  const items = useMemo(
    () => filterObjectives({ items: objectives ?? [], objectiveId }),
    [objectives, objectiveId],
  );

  const startMs = snapshotRangeStart({ from: timeRange.from }).getTime();
  const endMs = refreshMs;
  const seriesMode = mode === "status" ? null : mode;
  const seriesItems = seriesMode ? items : [];

  const snapshotReads: GatedRead<SnapshotsResult>[] = useGatedQueries({
    reads: client.getDailySnapshots.procedure,
    // The objectives come from a read the caller may already make; the gate
    // is checked on the first one (each objective inherits its system).
    gateInput: { objectiveId: seriesItems[0]?.objective.id },
    queries: seriesItems.map((item) => ({
      // Under the plugin's `[["slo"]]` prefix, so its mutation
      // invalidation also refreshes dashboard panels.
      queryKey: [
        ["slo"],
        "dashboards",
        "dailySnapshots",
        { objectiveId: item.objective.id, startMs, endMs },
      ],
      queryFn: () =>
        client.getDailySnapshots.call({
          objectiveId: item.objective.id,
          startDate: new Date(startMs),
          endDate: new Date(endMs),
        }),
    })),
    enabled: active && seriesItems.length > 0,
  });

  if (objectivesRead.state !== "ready") {
    return mergeReads<unknown, DataFrame[]>({
      reads: [objectivesRead],
      combine: () => [],
    });
  }
  if (!seriesMode) {
    return mergeReads<unknown, DataFrame[]>({
      reads: [objectivesRead],
      combine: () => [buildSloStatusFrame({ items })],
    });
  }
  if (items.length === 0) {
    // A ready list with no (matching) objectives: an empty series frame.
    return mergeReads<unknown, DataFrame[]>({
      reads: [objectivesRead],
      combine: () => [buildSloSeriesFrame({ mode: seriesMode, objectives: [] })],
    });
  }
  return mergeReads({
    reads: snapshotReads,
    combine: (results): DataFrame[] => [
      buildSloSeriesFrame({
        mode: seriesMode,
        objectives: items.map((item, i) => ({
          objectiveId: item.objective.id,
          name: objectiveLabel(item.objective),
          snapshots: results[i]?.snapshots ?? [],
        })),
      }),
    ],
  });
}
