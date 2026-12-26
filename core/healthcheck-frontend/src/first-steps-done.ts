import { usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  MAX_BULK_SYSTEM_IDS,
} from "@checkstack/healthcheck-common";

/**
 * Done detection of the "Add a health check" First steps step: some system
 * the person can see already has a health check assigned. It reuses the
 * entities query Home makes (the systems the person can read) plus one bulk
 * count call, so it adds a single cheap request. `undefined` while it is not
 * known: loading, or a read failed. Nobody is told to start over because a server did not answer.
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
  if (entities.state === "loading" || entities.state === "error") return undefined;
  if (entities.state !== "ready" || systemIds.length === 0) return false;
  if (counts.state === "loading" || counts.state === "error") return undefined;
  if (counts.state !== "ready") return false;
  return Object.values(counts.data.counts).some((count) => count > 0);
}
