import type { SafeDatabase } from "@checkstack/backend-api";
import { eq } from "drizzle-orm";
import { resolveRoute } from "@checkstack/common";
import {
  healthCheckAccess,
  healthcheckRoutes,
  pluginMetadata,
} from "@checkstack/healthcheck-common";
import {
  collectSecretReferenceCandidates,
  type SecretReferenceCandidate,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import * as schema from "./schema";

/** The persisted fields of a health check that can carry secret references. */
export interface HealthCheckSecretRow {
  id: string;
  name: string;
  config: Record<string, unknown>;
  collectors: unknown;
}

/** PURE: map health check rows (strategy config + collectors) to candidates. */
export function healthChecksToSecretCandidates({
  rows,
  secretNames,
}: {
  rows: readonly HealthCheckSecretRow[];
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  return collectSecretReferenceCandidates({
    objects: rows.map((row) => ({
      id: row.id,
      name: row.name,
      href: resolveRoute(healthcheckRoutes.routes.edit, { configId: row.id }),
      value: { config: row.config, collectors: row.collectors ?? [] },
    })),
    objectType: `${pluginMetadata.pluginId}.healthcheck`,
    secretNames,
  });
}

/**
 * Health checks report the configurations whose strategy config or collector
 * config references a secret. Compute-on-read from the shared configuration
 * table. Visible to callers who may read the configuration (global rule or a
 * team grant on it); others only get counts.
 */
export function createHealthCheckSecretReferenceContributor({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): SecretReferenceContributor {
  return {
    sourceId: "healthcheck",
    kindLabel: "Health check",
    access: { pluginMetadata, rule: healthCheckAccess.configuration.read },
    async listReferences({ secretNames }) {
      const t = schema.healthCheckConfigurations;
      const rows = await db
        .select({
          id: t.id,
          name: t.name,
          config: t.config,
          collectors: t.collectors,
        })
        .from(t)
        // Partial index `references_secrets`: only checks that mention a
        // secret are read, not the whole table.
        .where(eq(t.referencesSecrets, true));
      return healthChecksToSecretCandidates({ rows, secretNames });
    },
  };
}
