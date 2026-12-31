import { and, eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

/**
 * Remove what belongs to one person alone: their conversations (with the
 * messages) and their own memories. Memories about a system and skills are
 * shared with everyone and stay; audit and spend rows hold ids only and stay.
 * Safe to repeat.
 */
export async function deleteUserData({
  db,
  userId,
}: {
  /** A connection or transaction on this plugin's schema. */
  db: Pick<SafeDatabase<typeof schema>, "delete">;
  userId: string;
}): Promise<void> {
  await db
    .delete(schema.aiConversations)
    .where(eq(schema.aiConversations.userId, userId));
  await db
    .delete(schema.aiMemory)
    .where(and(eq(schema.aiMemory.ownerId, userId), eq(schema.aiMemory.scope, "user")));
}
