import type { SafeDatabase } from "@checkstack/backend-api";
import { eq } from "drizzle-orm";
import { resolveRoute } from "@checkstack/common";
import {
  automationAccess,
  automationRoutes,
  pluginMetadata,
} from "@checkstack/automation-common";
import {
  collectSecretReferenceCandidates,
  type SecretReferenceCandidate,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import * as schema from "./schema";

export interface AutomationSecretRow {
  id: string;
  name: string;
  definition: Record<string, unknown>;
}

/** PURE: map automation rows to secret reference candidates. */
export function automationsToSecretCandidates({
  rows,
  secretNames,
}: {
  rows: readonly AutomationSecretRow[];
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  return collectSecretReferenceCandidates({
    objects: rows.map((row) => ({
      id: row.id,
      name: row.name,
      href: resolveRoute(automationRoutes.routes.edit, {
        automationId: row.id,
      }),
      value: row.definition,
    })),
    objectType: `${pluginMetadata.pluginId}.automation`,
    secretNames,
  });
}

/**
 * Automations report definitions (actions, scripts, `secretEnv` mappings)
 * that reference a secret. Compute-on-read from the shared automations table.
 * Visible to callers holding the automation read rule; others get counts.
 */
export function createAutomationSecretReferenceContributor({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): SecretReferenceContributor {
  return {
    sourceId: "automation",
    kindLabel: "Automation",
    access: { pluginMetadata, rule: automationAccess.read },
    async listReferences({ secretNames }) {
      const t = schema.automations;
      const rows = await db
        .select({ id: t.id, name: t.name, definition: t.definition })
        .from(t)
        // Partial index `references_secrets`: only automations that mention a
        // secret are read, not the whole table.
        .where(eq(t.referencesSecrets, true));
      return automationsToSecretCandidates({ rows, secretNames });
    },
  };
}
