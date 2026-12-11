import { usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  MAX_BULK_SYSTEM_IDS,
} from "@checkstack/healthcheck-common";

/**
 * Done detection of the "Attach a health check" First steps step: some system
 * the person can see already has a health check assigned. It reuses the
 * entities query Home makes (the systems the person can read) plus one bulk
 * count call, so it adds a single cheap request. `undefined` while unknown.
 */
export function useHasAssignedCheck(): boolean | undefined {
  const catalogClient = usePluginClient(CatalogApi);
  const healthClient = usePluginClient(HealthCheckApi);
  const entities = catalogClient.getEntities.useGatedQuery({}, { staleTime: 30_000 });
  const systemIds = (entities.state === "ready" ? entities.data.systems : [])
    .slice(0, MAX_BULK_SYSTEM_IDS)
    .map((system) => system.id);
  const counts = healthClient.getBulkAssignedHealthCheckCounts.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0, staleTime: 30_000 },
  );
  // A failed request counts as "not done" so the tour never waits on it.
  if (entities.state === "loading") return undefined;
  if (entities.state !== "ready" || systemIds.length === 0) return false;
  if (counts.state === "loading") return undefined;
  if (counts.state !== "ready") return false;
  return Object.values(counts.data.counts).some((count) => count > 0);
}
