import { and, eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

/**
 * Replace the parents of one resource, in one transaction: a notification
 * dispatched meanwhile sees the old parents or the new ones, never none, and a
 * pod that stops in between leaves the old ones.
 */
export async function replaceResourceParents({
  db,
  childTargetTypeId,
  childResourceKey,
  parents,
}: {
  db: SafeDatabase<typeof schema>;
  childTargetTypeId: string;
  childResourceKey: string;
  parents: Array<{ parentTargetTypeId: string; parentResourceKey: string }>;
}): Promise<void> {
  const edges = schema.notificationResourceParents;
  await db.transaction(async (tx) => {
    await tx
      .delete(edges)
      .where(
        and(
          eq(edges.childTargetTypeId, childTargetTypeId),
          eq(edges.childResourceKey, childResourceKey),
        ),
      );
    if (parents.length === 0) return;
    await tx
      .insert(edges)
      .values(
        parents.map((parent) => ({
          childTargetTypeId,
          childResourceKey,
          parentTargetTypeId: parent.parentTargetTypeId,
          parentResourceKey: parent.parentResourceKey,
        })),
      )
      .onConflictDoNothing();
  });
}
