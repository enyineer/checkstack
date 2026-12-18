import { eq } from "drizzle-orm";
import {
  emitResourceLifecycle,
  withScopedTransaction,
  type EmitHookFn,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { tracestreamResourceTypes } from "@checkstack/tracestream-common";
import type * as schema from "./schema";
import { traceStreams } from "./schema";

/**
 * Clear the environment of every stream pointing at a deleted environment, so
 * a stream never carries a dangling id (it then shows in every environment).
 * Idempotent: a repeated delivery matches no rows. Every stream that changed is
 * announced as an `updated` stream (`changedFields: ["environmentId"]`) in the
 * SAME transaction as the write. Returns the ids of the streams that were changed.
 */
export async function clearDeletedEnvironment({
  db,
  environmentId,
  emitHook,
}: {
  db: SafeDatabase<typeof schema>;
  environmentId: string;
  emitHook: EmitHookFn;
}): Promise<string[]> {
  return withScopedTransaction({
    db,
    run: async (tx) => {
      const rows = await tx
        .update(traceStreams)
        .set({ environmentId: null })
        .where(eq(traceStreams.environmentId, environmentId))
        .returning({ id: traceStreams.id });
      const ids = rows.map((row) => row.id);
      await emitResourceLifecycle({
        emitHook,
        event: "updated",
        resourceType: tracestreamResourceTypes.stream,
        ids,
        changedFields: ["environmentId"],
        tx,
      });
      return ids;
    },
  });
}
