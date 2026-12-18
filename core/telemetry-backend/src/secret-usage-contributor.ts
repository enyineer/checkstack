import type { SafeDatabase } from "@checkstack/backend-api";
import { eq } from "drizzle-orm";
import { resolveRoute } from "@checkstack/common";
import {
  pluginMetadata,
  telemetryAccess,
  telemetryRoutes,
} from "@checkstack/telemetry-common";
import {
  collectSecretReferenceCandidates,
  type SecretReferenceCandidate,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import * as schema from "./schema";

export interface TelemetrySourceSecretRow {
  id: string;
  name: string;
  config: Record<string, unknown>;
}

/** PURE: map telemetry source rows to secret reference candidates. */
export function telemetrySourcesToSecretCandidates({
  rows,
  secretNames,
}: {
  rows: readonly TelemetrySourceSecretRow[];
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  return collectSecretReferenceCandidates({
    objects: rows.map((row) => ({
      id: row.id,
      name: row.name,
      href: resolveRoute(telemetryRoutes.routes.sources),
      value: row.config,
    })),
    objectType: `${pluginMetadata.pluginId}.source`,
    secretNames,
  });
}

/**
 * Telemetry reports sources whose config references a secret by template.
 * The `__tlsecret__` inline markers are platform-internal and never reported.
 * Visible to callers holding the source read rule; others get counts.
 */
export function createTelemetrySecretReferenceContributor({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): SecretReferenceContributor {
  return {
    sourceId: "telemetry",
    kindLabel: "Telemetry source",
    access: { pluginMetadata, rule: telemetryAccess.read },
    async listReferences({ secretNames }) {
      const t = schema.telemetrySources;
      const rows = await db
        .select({ id: t.id, name: t.name, config: t.config })
        .from(t)
        // Partial index `references_secrets`: only sources that mention a
        // secret are read, not the whole table.
        .where(eq(t.referencesSecrets, true));
      return telemetrySourcesToSecretCandidates({ rows, secretNames });
    },
  };
}
