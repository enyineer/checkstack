import { eq, lt } from "drizzle-orm";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import { twilioCalls, type TwilioCallRow } from "./schema";
import type * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** What a locked section changes on the call row. */
export type CallPatch = Partial<
  Pick<
    TwilioCallRow,
    | "turn"
    | "lastResponse"
    | "seenStatuses"
    | "callSid"
    | "pending"
    | "fillers"
  >
>;

const MAX_SEEN_STATUSES = 50;

/** How long finished call rows are kept. */
export const CALL_ROW_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** The call table behind the webhooks. Every pod reads and writes the same rows. */
export function createTwilioCallStore({
  db,
  advisoryLock,
}: {
  db: Db;
  advisoryLock: Pick<AdvisoryLockService, "withXactLock">;
}) {
  const find = async ({
    callId,
  }: {
    callId: string;
  }): Promise<TwilioCallRow | undefined> => {
    const [row] = await db
      .select()
      .from(twilioCalls)
      .where(eq(twilioCalls.callId, callId));
    return row;
  };

  return {
    find,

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
      const row = await find({ callId });
      if (!row) {
        throw new Error("The call record vanished while it was saved", {
          cause: { callId },
        });
      }
      return { created: false, row };
    },

    /** Whether a call Twilio knows already belongs to one of ours. */
    async hasSid({ callSid }: { callSid: string }): Promise<boolean> {
      const [row] = await db
        .select({ callId: twilioCalls.callId })
        .from(twilioCalls)
        .where(eq(twilioCalls.callSid, callSid));
      return row !== undefined;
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
     * Run `run` while holding the call's lock, so webhooks for one call apply
     * one at a time even when they land on different pods. The patch it returns
     * is saved before the lock is released; when it throws, nothing changes and
     * the request can be retried. `undefined` when the call is unknown.
     *
     * The lock is held on the lock pool, never on a connection of the pool `run`
     * needs for its own queries. Keep `run` short: no request to an assistant.
     */
    async locked<T>({
      callId,
      run,
    }: {
      callId: string;
      run: (row: TwilioCallRow) => Promise<{ result: T; patch?: CallPatch }>;
    }): Promise<T | undefined> {
      return advisoryLock.withXactLock({
        key: `voice-twilio:call:${callId}`,
        fn: async () => {
          const row = await find({ callId });
          if (!row) return;
          const { result, patch } = await run(row);
          if (patch) {
            await db
              .update(twilioCalls)
              .set({
                ...patch,
                ...(patch.seenStatuses
                  ? {
                      seenStatuses:
                        patch.seenStatuses.slice(-MAX_SEEN_STATUSES),
                    }
                  : {}),
                updatedAt: new Date(),
              })
              .where(eq(twilioCalls.callId, callId));
          }
          return result;
        },
      });
    },

    async prune({ before }: { before: Date }): Promise<void> {
      await db.delete(twilioCalls).where(lt(twilioCalls.createdAt, before));
    },
  };
}

export type TwilioCallStore = ReturnType<typeof createTwilioCallStore>;
