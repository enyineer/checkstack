import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as schema from "./schema";
import { traceStreams } from "./schema";

/**
 * Clear the environment of every stream pointing at a deleted environment, so
 * a stream never carries a dangling id (it then shows in every environment).
 * Idempotent: a repeated delivery matches no rows. Returns the affected count.
 */
export async function clearDeletedEnvironment({
  db,
  environmentId,
}: {
  db: SafeDatabase<typeof schema>;
  environmentId: string;
}): Promise<number> {
  const rows = await db
    .update(traceStreams)
    .set({ environmentId: null })
    .where(eq(traceStreams.environmentId, environmentId))
    .returning({ id: traceStreams.id });
  return rows.length;
}
