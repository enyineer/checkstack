import type { SafeDatabase } from "@checkstack/backend-api";
import { sql } from "drizzle-orm";
import * as schema from "./schema";

/**
 * Clear the stored content hash of every repository-managed entity that
 * references `secretName`, so the next sync cycle re-reconciles it with the
 * secret's current value. Called when the Secrets platform reports that the
 * secret was rotated or deleted.
 */
export async function invalidateProvenanceForSecret({
  db,
  secretName,
}: {
  db: SafeDatabase<typeof schema>;
  secretName: string;
}): Promise<void> {
  await db
    .update(schema.provenance)
    .set({ lastSyncHash: "" })
    .where(sql`${secretName} = ANY(${schema.provenance.secretRefs})`);
}
