import { and, inArray, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CallStatus } from "@checkstack/voice-common";
import { callRecords } from "./schema";
import type * as schema from "./schema";

export const pruneCallRecordsJob = {
  id: "prune-call-records",
  label: "Delete old phone call records",
  intervalSeconds: 3600,
} as const;

/** Statuses of a call that has ended. */
const FINISHED: CallStatus[] = ["completed", "no_answer", "busy", "failed"];

/**
 * Delete the finished calls last changed before `before`, `batch` rows at a
 * time so no statement holds many row locks. Returns how many were deleted.
 */
export async function pruneCallRecords({
  db,
  before,
  batch = 500,
}: {
  db: SafeDatabase<typeof schema>;
  before: Date;
  batch?: number;
}): Promise<number> {
  let removed = 0;
  for (;;) {
    const old = db
      .select({ callId: callRecords.callId })
      .from(callRecords)
      .where(
        and(
          inArray(callRecords.status, FINISHED),
          lt(callRecords.updatedAt, before),
        ),
      )
      .limit(batch);
    const deleted = await db
      .delete(callRecords)
      .where(inArray(callRecords.callId, old))
      .returning({ callId: callRecords.callId });
    removed += deleted.length;
    if (deleted.length < batch) return removed;
  }
}
