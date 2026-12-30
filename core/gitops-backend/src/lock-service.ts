import { and, eq } from "drizzle-orm";
import type { GitOpsLockService, SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { CHECKSTACK_NAMESPACE } from "@checkstack/gitops-common";

/**
 * The GitOps lock: an object is locked while it has provenance, i.e. a
 * repository manages it. Reads the shared provenance table, so every pod
 * answers the same.
 */
export function createGitOpsLockService({
  getDb,
}: {
  getDb: () => SafeDatabase<typeof schema>;
}): GitOpsLockService {
  return {
    async isLocked({ namespace = CHECKSTACK_NAMESPACE, kind, entityId }) {
      const rows = await getDb()
        .select({ id: schema.provenance.id })
        .from(schema.provenance)
        .where(
          and(
            eq(schema.provenance.namespace, namespace),
            eq(schema.provenance.kind, kind),
            eq(schema.provenance.entityId, entityId),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
  };
}
