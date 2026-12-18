import { eq, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { twilioCalls, type TwilioCallRow } from "./schema";
import type * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** What a locked section changes on the call row. */
export type CallPatch = Partial<
  Pick<TwilioCallRow, "turn" | "lastResponse" | "seenStatuses" | "callSid">
>;

const MAX_SEEN_STATUSES = 50;

/** How long finished call rows are kept. */
export const CALL_ROW_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** The call table behind the webhooks. Every pod reads and writes the same rows. */
export function createTwilioCallStore({ db }: { db: Db }) {
  return {
    /** Create the row for a call. `created` is false when the call was placed before. */
    async begin({
      callId,
    }: {
      callId: string;
    }): Promise<{ created: boolean; row: TwilioCallRow }> {
      const inserted = await db
        .insert(twilioCalls)
        .values({ callId })
        .onConflictDoNothing()
        .returning();
      if (inserted[0]) return { created: true, row: inserted[0] };
      const [row] = await db
        .select()
        .from(twilioCalls)
        .where(eq(twilioCalls.callId, callId));
      if (!row) throw new Error(`Call row ${callId} vanished`);
      return { created: false, row };
    },

    async setSid({
      callId,
      callSid,
    }: {
      callId: string;
      callSid: string;
    }): Promise<void> {
      await db
        .update(twilioCalls)
        .set({ callSid, updatedAt: new Date() })
        .where(eq(twilioCalls.callId, callId));
    },

    /**
     * Run `run` while holding the call's row lock, so webhooks for one call
     * apply one at a time even when they land on different pods. The patch it
     * returns commits with the lock; when it throws, nothing changes and the
     * request can be retried. `undefined` when the call is unknown.
     */
    async locked<T>({
      callId,
      run,
    }: {
      callId: string;
      run: (row: TwilioCallRow) => Promise<{ result: T; patch?: CallPatch }>;
    }): Promise<T | undefined> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(twilioCalls)
          .where(eq(twilioCalls.callId, callId))
          .for("update");
        if (!row) return;
        const { result, patch } = await run(row);
        if (patch) {
          await tx
            .update(twilioCalls)
            .set({
              ...patch,
              ...(patch.seenStatuses
                ? { seenStatuses: patch.seenStatuses.slice(-MAX_SEEN_STATUSES) }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(twilioCalls.callId, callId));
        }
        return result;
      });
    },

    async prune({ before }: { before: Date }): Promise<void> {
      await db.delete(twilioCalls).where(lt(twilioCalls.createdAt, before));
    },
  };
}

export type TwilioCallStore = ReturnType<typeof createTwilioCallStore>;
