import { z } from "zod";

// The driver puts the SQLSTATE in `code`; Drizzle wraps that error in `cause`.
const SqlErrorSchema = z.object({ code: z.string().length(5) });
const WrappedSqlErrorSchema = z.object({ cause: SqlErrorSchema });

function sqlStateClass(error: unknown): string | undefined {
  const direct = SqlErrorSchema.safeParse(error);
  if (direct.success) return direct.data.code.slice(0, 2);
  const wrapped = WrappedSqlErrorSchema.safeParse(error);
  return wrapped.success ? wrapped.data.cause.code.slice(0, 2) : undefined;
}

/** Waits before the next attempt after an error that may pass (a failover, a deadlock). */
const RETRY_DELAYS_MS = [100, 1000];

/** A batch in which nearly everything is refused is given up after this many writes. */
const MAX_WRITES = 100;

export interface BatchOutcome<Item, Result> {
  /** The result of every write that worked (one, unless the batch was split). */
  written: Result[];
  /** What could not be written. */
  dropped: Item[];
  /** Why, for the log: the last error. */
  error?: unknown;
}

/**
 * Write a flush batch and lose as little of it as possible. `write` must be
 * atomic: it stores all items it gets or, when it throws, none.
 *
 * - The database refuses a VALUE (SQLSTATE class 22 or 54): the batch is halved
 *   until only the refused items are left over.
 * - Any other error may pass: the same items are written again, then given up.
 */
export async function writeBatch<Item, Result>({
  items,
  write,
  retryDelaysMs = RETRY_DELAYS_MS,
}: {
  items: Item[];
  write: (items: Item[]) => Promise<Result>;
  retryDelaysMs?: readonly number[];
}): Promise<BatchOutcome<Item, Result>> {
  const outcome: BatchOutcome<Item, Result> = { written: [], dropped: [] };
  let writes = 0;

  async function writePart(part: Item[]): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      if (writes >= MAX_WRITES) break;
      writes += 1;
      try {
        outcome.written.push(await write(part));
        return;
      } catch (error) {
        outcome.error = error;
        const sqlClass = sqlStateClass(error);
        if (sqlClass === "22" || sqlClass === "54") {
          if (part.length === 1) break;
          const middle = Math.ceil(part.length / 2);
          await writePart(part.slice(0, middle));
          await writePart(part.slice(middle));
          return;
        }
        const delayMs = retryDelaysMs[attempt];
        // A broken reference (class 23: the stream is gone) stays broken.
        if (delayMs === undefined || sqlClass === "23") break;
        await Bun.sleep(delayMs);
      }
    }
    outcome.dropped.push(...part);
  }

  await writePart(items);
  return outcome;
}
