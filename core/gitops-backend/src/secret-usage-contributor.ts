import { qualifiedKindName } from "@checkstack/gitops-common";
import { sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { gitopsAccess, pluginMetadata } from "@checkstack/gitops-common";
import type {
  SecretReferenceCandidate,
  SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import * as schema from "./schema";

/** Rows of `provenance` that carry secret references. */
export interface ProvenanceSecretRow {
  id: string;
  namespace: string;
  kind: string;
  entityName: string;
  repository: string;
  filePath: string;
  secretRefs: string[] | null;
}

/** PURE: one candidate per (secret, provenance entry). */
export function provenanceRowsToCandidates({
  rows,
  secretNames,
}: {
  rows: readonly ProvenanceSecretRow[];
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  const wanted =
    secretNames && secretNames.length > 0 ? new Set(secretNames) : undefined;
  const candidates: SecretReferenceCandidate[] = [];
  for (const row of rows) {
    for (const secretName of new Set(row.secretRefs)) {
      if (wanted && !wanted.has(secretName)) continue;
      candidates.push({
        secretName,
        objectType: `${pluginMetadata.pluginId}.provenance`,
        objectId: row.id,
        objectName: `${qualifiedKindName(row)} ${row.entityName}`,
        fieldPath: `${row.repository}:${row.filePath}`,
      });
    }
  }
  return candidates;
}

/**
 * GitOps reports the repository-managed entities whose spec references a
 * secret. Reads the `provenance.secret_refs` column materialized at reconcile
 * time (shared DB, no scan). Visible to callers who may read GitOps providers
 * (repository and file paths are admin information); others only get counts.
 */
export function createGitOpsSecretReferenceContributor({
  getDb,
}: {
  getDb: () => SafeDatabase<typeof schema> | undefined;
}): SecretReferenceContributor {
  return {
    id: "gitops",
    label: "GitOps",
    access: { pluginMetadata, rule: gitopsAccess.provider.read },
    async listReferences({ secretNames }) {
      const db = getDb();
      if (!db) return [];
      const p = schema.provenance;
      const rows = await db
        .select({
          id: p.id,
          namespace: p.namespace,
          kind: p.kind,
          entityName: p.entityName,
          repository: p.repository,
          filePath: p.filePath,
          secretRefs: p.secretRefs,
        })
        .from(p)
        // Only entries that reference any secret; the name filter is applied
        // in `provenanceRowsToCandidates` (one row per managed entity, small).
        .where(sql`coalesce(cardinality(${p.secretRefs}), 0) > 0`);
      return provenanceRowsToCandidates({ rows, secretNames });
    },
  };
}
