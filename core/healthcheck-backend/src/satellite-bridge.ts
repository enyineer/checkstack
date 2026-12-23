import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { SatelliteCheckBridge } from "@checkstack/satellite-backend-api/host";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import type { HealthRunReaction } from "./queue-executor";
import { ingestSatelliteResult } from "./satellite-ingest";
import { resolveSatelliteConfigSecrets } from "./satellite-config-secrets";

/**
 * The health-check half of the satellite channel. satellite-backend OWNS the
 * {@link SatelliteCheckBridge} contract; this plugin supplies it so satellite
 * (platform) never imports a health-check package.
 */
export function createSatelliteCheckBridge({
  service,
  cache,
  catalogClient,
  reactToSatelliteRun,
  registry,
  collectorRegistry,
  secretDeps,
}: {
  service: HealthCheckService;
  cache: HealthCheckCache;
  catalogClient: InferClient<typeof CatalogApi>;
  reactToSatelliteRun?: (run: HealthRunReaction) => Promise<void>;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  secretDeps: HealthCheckSecretsDeps;
}): SatelliteCheckBridge {
  const getAssignmentsForSatellite: SatelliteCheckBridge["getAssignmentsForSatellite"] =
    ({ satelliteId }) => service.getAssignmentsForSatellite(satelliteId);

  return {
    getAssignmentsForSatellite,
    ingestResult: ({ satelliteId, sourceLabel, result }) =>
      ingestSatelliteResult({
        input: {
          configId: result.configId,
          systemId: result.systemId,
          status: result.status,
          latencyMs: result.latencyMs,
          result: result.result,
          executedAt: result.executedAt,
          sourceId: satelliteId,
          sourceLabel,
          // The environment this satellite ran for. Absent from an older
          // satellite, which stores the run env-less exactly as before.
          environmentId: result.environmentId ?? null,
        },
        service,
        cache,
        catalogClient,
        reactToSatelliteRun,
        secretDeps,
      }),
    resolveConfigSecrets: ({ satelliteId, configId }) =>
      resolveSatelliteConfigSecrets({
        satelliteId,
        configId,
        getAssignmentsForSatellite: (id) =>
          getAssignmentsForSatellite({ satelliteId: id }),
        registry,
        collectorRegistry,
        deps: secretDeps,
      }),
  };
}
