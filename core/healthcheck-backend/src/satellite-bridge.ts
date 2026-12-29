import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { ResultMessage } from "@checkstack/satellite-common";
import type { SatelliteCheckBridge } from "@checkstack/satellite-backend-api/host";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import type { HealthRunReaction } from "./queue-executor";
import { ingestSatelliteResult } from "./satellite-ingest";
import { resolveSatelliteConfigSecrets } from "./satellite-config-secrets";

/**
 * When a satellite ran a check, in the core's own time. A satellite's clock
 * may be wrong, so the age it reports counts; only an agent that sends none is
 * taken by its clock, and never into the future. A run dated ahead would stay
 * the newest one and hide every later result.
 */
export function executionTime({
  result,
  receivedAt,
}: {
  result: Pick<ResultMessage, "executedAt" | "ageMs">;
  receivedAt: Date;
}): Date {
  const time =
    result.ageMs === undefined
      ? new Date(result.executedAt).getTime()
      : receivedAt.getTime() - result.ageMs;
  // Out of the range of a date: no usable time at all.
  if (Number.isNaN(new Date(time).getTime()) || time < 0) return receivedAt;
  return new Date(Math.min(time, receivedAt.getTime()));
}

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
  return {
    getAssignmentsForSatellite: ({ satelliteId }) =>
      service.getAssignmentsForSatellite(satelliteId),
    getAssignedCheck: (input) => service.getAssignedCheck(input),
    ingestResult: ({ satelliteId, sourceLabel, result }) =>
      ingestSatelliteResult({
        input: {
          configId: result.configId,
          systemId: result.systemId,
          status: result.status,
          latencyMs: result.latencyMs,
          result: result.result,
          executedAt: executionTime({ result, receivedAt: new Date() }),
          // A result is sent again until it is confirmed; it counts once.
          ...(result.resultId === undefined
            ? {}
            : { idempotencyKey: `satellite:${satelliteId}:${result.resultId}` }),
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
        getAssignedCheck: (input) => service.getAssignedCheck(input),
        registry,
        collectorRegistry,
        deps: secretDeps,
      }),
  };
}
