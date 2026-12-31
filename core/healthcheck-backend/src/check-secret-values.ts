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
 * A value that cannot be resolved now (its secret was deleted, the store is
 * down) makes the set incomplete instead of failing: what a run found out must
 * still count. The caller then keeps nothing that could contain the value.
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
}): Promise<{ values: Set<string>; complete: boolean }> {
  const values = new Set<string>();
  let complete = true;
  if (!deps) return { values, complete };
  const add = async (resolve: () => Promise<Record<string, string>>) => {
    try {
      for (const value of Object.values(await resolve())) {
        if (value.length > 0) values.add(value);
      }
    } catch {
      complete = false;
    }
  };

  const strategySchema = registry.getStrategy(strategyId)?.config.schema;
  if (strategySchema) {
    await add(() =>
      collectConfigSecretValues({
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
      await add(() =>
        collectConfigSecretValues({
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
      await add(async () => {
        const { env } = await deps.secretResolver.resolveForRun({
          secretEnv: declared.data,
        });
        return env;
      });
    }
  }
  return { values, complete };
}
