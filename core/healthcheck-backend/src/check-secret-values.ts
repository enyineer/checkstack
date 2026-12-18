import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import { secretEnvMappingSchema } from "@checkstack/secrets-common";
import {
  collectConfigSecretValues,
  type HealthCheckSecretsDeps,
} from "./config-secrets";

/**
 * Every secret VALUE a stored check hands to whoever runs it: the strategy
 * config's secret fields, each collector entry's config secret fields, and
 * each collector's resolved `secretEnv`. Exactly the set the core delivers to
 * a satellite (config secrets via `resolveSatelliteConfigSecrets`, `secretEnv`
 * via the run-secret resolver), so satellite ingest can mask the run's result
 * and captures with the same values a local run masks with.
 *
 * Memory-only; the values are never persisted or logged. Without secret deps
 * (a test harness) there is nothing resolvable, so the set is empty.
 */
export async function resolveCheckSecretValues({
  configurationId,
  strategyId,
  config,
  collectors,
  registry,
  collectorRegistry,
  deps,
}: {
  configurationId: string;
  strategyId: string;
  config: Record<string, unknown>;
  collectors: ReadonlyArray<CollectorConfigEntry>;
  registry: Pick<HealthCheckRegistry, "getStrategy">;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
  deps: HealthCheckSecretsDeps | undefined;
}): Promise<Set<string>> {
  const values = new Set<string>();
  if (!deps) return values;
  const add = (record: Record<string, string>) => {
    for (const value of Object.values(record)) {
      if (value.length > 0) values.add(value);
    }
  };

  const strategySchema = registry.getStrategy(strategyId)?.config.schema;
  if (strategySchema) {
    add(
      await collectConfigSecretValues({
        configurationId,
        scope: { kind: "strategy" },
        schema: strategySchema,
        config,
        deps,
      }),
    );
  }

  for (const entry of collectors) {
    const schema = collectorRegistry.getCollector(entry.collectorId)?.collector
      .config.schema;
    if (schema) {
      add(
        await collectConfigSecretValues({
          configurationId,
          scope: { kind: "collector", entryId: entry.id },
          schema,
          config: entry.config,
          deps,
        }),
      );
    }
    const declared = secretEnvMappingSchema.safeParse(
      (entry.config as { secretEnv?: unknown }).secretEnv,
    );
    if (declared.success && Object.keys(declared.data).length > 0) {
      const resolved = await deps.secretResolver.resolveForRun({
        secretEnv: declared.data,
      });
      add(resolved.env);
    }
  }
  return values;
}
