import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
import {
  SloApi,
  buildSloSeriesFrame,
  buildSloStatusFrame,
  filterObjectives,
  objectiveLabel,
  sloAccess,
  sloObjectivesDataSourceSpec,
  snapshotRangeStart,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";

/**
 * Wall-screen snapshot reader of the `slo.objectives` dashboard data source
 * (see `dashboardSnapshotExtensionPoint`). It reuses the frontend's frame
 * mapping (`@checkstack/slo-common`).
 *
 * Access: the dashboards plugin has already checked that the link's creator
 * can read the query's system, which is what `getObjectivesForSystem`
 * requires. Daily snapshots are gated per objective, so `gate` narrows the
 * objectives to those the creator may read before any history is requested.
 */
export const sloObjectivesSnapshotReader: DashboardSnapshotReader<SloObjectivesQuery> =
  {
    dataSourceId: sloObjectivesDataSourceSpec.dataSourceId,
    async read({ query, systemId, timeRange, gate, rpcClient }) {
      const client = rpcClient.forPlugin(SloApi);
      const items = filterObjectives({
        items: await client.getObjectivesForSystem({ systemId }),
        objectiveId: query.objectiveId,
      });
      if (query.mode === "status") {
        return { status: "ok", frames: [buildSloStatusFrame({ items })] };
      }
      const allowedIds = new Set(
        await gate({
          accessRule: sloAccess.slo.read,
          ids: items.map((item) => item.objective.id),
        }),
      );
      const allowed = items.filter((item) => allowedIds.has(item.objective.id));
      if (items.length > 0 && allowed.length === 0) {
        return { status: "restricted" };
      }
      const startDate = snapshotRangeStart({ from: timeRange.from });
      const histories = await Promise.all(
        allowed.map((item) =>
          client.getDailySnapshots({
            objectiveId: item.objective.id,
            startDate,
            endDate: timeRange.to,
          }),
        ),
      );
      return {
        status: "ok",
        frames: [
          buildSloSeriesFrame({
            mode: query.mode,
            objectives: allowed.map((item, index) => ({
              objectiveId: item.objective.id,
              name: objectiveLabel(item.objective),
              snapshots: histories[index]?.snapshots ?? [],
            })),
          }),
        ],
      };
    },
  };
