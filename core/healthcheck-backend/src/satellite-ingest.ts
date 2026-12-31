import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type {
  HealthCheckRunResult,
  HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import type { HealthCheckService, ProcessedSatelliteResult } from "./service";
import { isUniqueViolation } from "./push-run-recorder";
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
  /** When the satellite ran the check. */
  executedAt: Date;
  /** Names this one result; the same key again records nothing. */
  idempotencyKey?: string;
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
  const processed = await service.processSatelliteResult({
    configId: input.configId,
    status: input.status,
    result: input.result,
    secretDeps,
  });
  // Paused or deleted since the satellite last heard of it: no run to record.
  if (!processed) return;
  try {
    await recordResult({ input, processed, service, cache, catalogClient, reactToSatelliteRun });
  } catch (error) {
    // Recorded already, and only its confirmation got lost.
    const { idempotencyKey } = input;
    if (
      idempotencyKey &&
      isUniqueViolation(error) &&
      (await service.isRunRecorded(idempotencyKey))
    ) {
      return;
    }
    throw error;
  }
}

async function recordResult({
  input,
  processed: { status, resultRecord, configName },
  service,
  cache,
  catalogClient,
  reactToSatelliteRun,
}: {
  input: SatelliteResultInput;
  processed: ProcessedSatelliteResult;
  service: HealthCheckService;
  cache: HealthCheckCache;
  catalogClient: InferClient<typeof CatalogApi>;
  reactToSatelliteRun?: (run: HealthRunReaction) => Promise<void>;
}): Promise<void> {
  const { idempotencyKey } = input;
  if (reactToSatelliteRun) {
    // Previously ingest only inserted the row, so a satellite-detected outage
    // fired no notifications or automations - routing it through the shared
    // post-run path is what keeps the two from drifting.
    // A name that cannot be read now is left out: the report then uses the
    // last known one. The result itself must never be lost over a name.
    const { environmentId } = input;
    const [system, environments] = await Promise.all([
      catalogClient.getSystem({ systemId: input.systemId }).catch(() => null),
      environmentId
        ? catalogClient.resolveEnvironments({ environmentIds: [environmentId] }).catch(() => [])
        : [],
    ]);
    const environmentName = environments.find(({ id }) => id === environmentId)?.name;
    await reactToSatelliteRun({
      systemId: input.systemId,
      ...(system?.name ? { systemName: system.name } : {}),
      configId: input.configId,
      configName,
      environmentId: environmentId ?? null,
      ...(environmentName ? { environmentName } : {}),
      status,
      latencyMs: input.latencyMs,
      result: resultRecord,
      sourceId: input.sourceId,
      sourceLabel: input.sourceLabel,
      // The run's own time, not the time it arrived: results kept through a
      // lost connection arrive late and in a burst.
      runTimestamp: input.executedAt,
      stampRowTimestamp: true,
      ...(idempotencyKey ? { idempotencyKey } : {}),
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
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
  await cache.invalidateSystem(input.systemId);
}
