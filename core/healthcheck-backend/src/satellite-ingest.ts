import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type {
  HealthCheckRunResult,
  HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthRunReaction } from "./queue-executor";
import type { HealthCheckSecretsDeps } from "./config-secrets";

/** One result a satellite executed, as the core ingests it. */
export interface SatelliteResultInput {
  configId: string;
  systemId: string;
  status: HealthCheckStatus;
  latencyMs?: number;
  result?: HealthCheckRunResult;
  executedAt: string;
  sourceId: string;
  sourceLabel: string;
  /** Absent/null stores the run env-less (what an older satellite sends). */
  environmentId?: string | null;
}

/**
 * Ingest a satellite's raw result: evaluate assertions, strip ephemeral
 * fields, resolve the check name WITHOUT persisting, then persist + REACT
 * through the SAME core post-run path a local run uses (reactive entity, cache
 * reconcile, signals, automation hooks, transition, notification).
 *
 * Shared by the `ingestSatelliteResult` RPC and the satellite check bridge so
 * the two entry points cannot drift.
 */
export async function ingestSatelliteResult({
  input,
  service,
  cache,
  catalogClient,
  reactToSatelliteRun,
  secretDeps,
}: {
  input: SatelliteResultInput;
  service: HealthCheckService;
  cache: HealthCheckCache;
  catalogClient: InferClient<typeof CatalogApi>;
  reactToSatelliteRun?: (run: HealthRunReaction) => Promise<void>;
  /** Resolves the check's secret values so the result is stored masked. */
  secretDeps: HealthCheckSecretsDeps | undefined;
}): Promise<void> {
  const { status, resultRecord, configName } =
    await service.processSatelliteResult({
      configId: input.configId,
      status: input.status,
      result: input.result,
      secretDeps,
    });

  if (reactToSatelliteRun) {
    // Previously ingest only inserted the row, so a satellite-detected outage
    // fired no notifications or automations - routing it through the shared
    // post-run path is what keeps the two from drifting.
    const system = await catalogClient
      .getSystem({ systemId: input.systemId })
      .catch(() => null);
    await reactToSatelliteRun({
      systemId: input.systemId,
      systemName: system?.name ?? input.systemId,
      configId: input.configId,
      configName,
      environmentId: input.environmentId ?? null,
      // The env NAME is intentionally omitted (no extra catalog round-trip):
      // the notifier falls back to the system name.
      status,
      latencyMs: input.latencyMs,
      result: resultRecord,
      sourceId: input.sourceId,
      sourceLabel: input.sourceLabel,
      runTimestamp: new Date(input.executedAt),
    });
    return;
  }

  // No reactor wired (older host / test harness): fall back to a bare persist
  // + cache refresh so the run is still recorded. The real host always wires
  // the reactor above.
  await service.insertSatelliteRun({
    configId: input.configId,
    systemId: input.systemId,
    environmentId: input.environmentId ?? null,
    status,
    latencyMs: input.latencyMs,
    result: resultRecord,
    sourceId: input.sourceId,
    sourceLabel: input.sourceLabel,
    executedAt: input.executedAt,
  });
  await cache.invalidateSystem(input.systemId);
}
