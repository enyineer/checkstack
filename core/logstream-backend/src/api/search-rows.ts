import { ORPCError } from "@orpc/server";
import { and, desc, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withScopedTransaction, type SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import { logEvents } from "../schema";

/**
 * How long one search may take. A text that hardly occurs is looked for in
 * every stored line of the time range, and each search holds a connection of
 * the pool that everything else needs too.
 */
export const SEARCH_TIMEOUT_MS = 5000;

/** The query of `statement_timeout` (SQLSTATE `query_canceled`), or its cause. */
const CanceledSchema = z.union([
  z.object({ code: z.literal("57014") }),
  z.object({ cause: z.object({ code: z.literal("57014") }) }),
]);

/** The newest lines that match, within {@link SEARCH_TIMEOUT_MS}. */
export async function searchLogEventRows({
  db,
  conditions,
  limit,
  timeoutMs = SEARCH_TIMEOUT_MS,
}: {
  db: SafeDatabase<typeof schema>;
  conditions: SQL[];
  limit: number;
  /** Overridable for tests. */
  timeoutMs?: number;
}): Promise<(typeof logEvents.$inferSelect)[]> {
  try {
    return await withScopedTransaction({
      db,
      run: async (tx) => {
        await tx.execute(
          sql`SET LOCAL statement_timeout = ${sql.raw(String(timeoutMs))}`,
        );
        return tx
          .select()
          .from(logEvents)
          .where(and(...conditions))
          .orderBy(desc(logEvents.ts), desc(logEvents.id))
          .limit(limit);
      },
    });
  } catch (error) {
    if (!CanceledSchema.safeParse(error).success) throw error;
    // Not a server fault: the same search would take as long again.
    throw new ORPCError("BAD_REQUEST", {
      message:
        "The search took too long. Choose a shorter time range, or filter by severity or pattern as well.",
    });
  }
}
