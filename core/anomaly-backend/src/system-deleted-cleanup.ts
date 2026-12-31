import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import type { AnomalyEntityWriter } from "./anomaly-entity";
import type { AnomalyRouterCache } from "./router-cache";

type Db = SafeDatabase<typeof schema>;

/**
 * Remove everything anomaly detection stored for a deleted catalog system:
 * its anomalies (through the entity writer, so transitions stay consistent),
 * its baselines, its per-assignment overrides and the per-user mutes. None of
 * these tables has a foreign key into the catalog schema, so nothing cascades
 * on its own.
 *
 * Idempotent: running it again for the same id is a no-op, which matters
 * because the tombstone is delivered at-least-once.
 */
export async function removeSystemAnomalyData({
  db,
  entityWriter,
  cache,
  systemId,
}: {
  db: Db;
  entityWriter: AnomalyEntityWriter;
  cache: Pick<AnomalyRouterCache, "invalidateAnomalies" | "invalidateBaselines">;
  systemId: string;
}): Promise<void> {
  const anomalyRows = await db
    .select({ id: schema.anomalies.id })
    .from(schema.anomalies)
    .where(eq(schema.anomalies.systemId, systemId));
  for (const { id } of anomalyRows) {
    await entityWriter.remove({
      id,
      apply: async ({ tx }) => {
        await tx.delete(schema.anomalies).where(eq(schema.anomalies.id, id));
      },
    });
  }
  await db
    .delete(schema.anomalyBaselines)
    .where(eq(schema.anomalyBaselines.systemId, systemId));
  await db
    .delete(schema.anomalyAssignments)
    .where(eq(schema.anomalyAssignments.systemId, systemId));
  await db
    .delete(schema.anomalyNotificationMutes)
    .where(eq(schema.anomalyNotificationMutes.systemId, systemId));
  await Promise.all([cache.invalidateAnomalies(), cache.invalidateBaselines()]);
}
