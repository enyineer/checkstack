import { desc, gt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import type { SkippedJobs } from "@checkstack/queue-api";
import { queueSkippedJobs } from "../schema";
import type * as backendSchema from "../schema";

/** How long skipped jobs stay on the queue page. */
const SHOW_FOR_MS = 7 * 24 * 60 * 60_000;
/** After an outage many jobs are skipped at once: one log line, one write. */
const FLUSH_AFTER_MS = 5000;

/** Counts the skipped jobs of the whole cluster (Postgres in production). */
export interface SkippedJobsStore {
  add(args: { skipped: SkippedJobs; now: Date }): Promise<void>;
  list(args: { since: Date }): Promise<SkippedJobs[]>;
}

export function createPostgresSkippedJobsStore({
  db,
}: {
  db: SafeDatabase<typeof backendSchema>;
}): SkippedJobsStore {
  const t = queueSkippedJobs;
  return {
    add: async ({ skipped, now }) => {
      // An entry nobody sees any more starts over.
      const forgotten = sql`${t.lastSkippedAt} < ${new Date(now.getTime() - SHOW_FOR_MS)}`;
      await db
        .insert(t)
        .values(skipped)
        .onConflictDoUpdate({
          target: [t.queue, t.consumerGroup],
          set: {
            count: sql`CASE WHEN ${forgotten} THEN excluded."count" ELSE ${t.count} + excluded."count" END`,
            oldestDueAt: sql`CASE WHEN ${forgotten} THEN excluded."oldest_due_at" ELSE LEAST(${t.oldestDueAt}, excluded."oldest_due_at") END`,
            lastSkippedAt: sql`GREATEST(${t.lastSkippedAt}, excluded."last_skipped_at")`,
          },
        });
    },
    list: async ({ since }) =>
      await db
        .select()
        .from(t)
        .where(gt(t.lastSkippedAt, since))
        .orderBy(desc(t.lastSkippedAt)),
  };
}

/**
 * Collects the jobs consumers left undone because they were too old. This
 * process only buffers for a few seconds; the counts live in the shared store,
 * so every pod shows the same.
 */
export class SkippedJobsRecorder {
  private readonly buffer = new Map<string, SkippedJobs>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    private readonly options: {
      store: SkippedJobsStore;
      logger: Logger;
      now?: () => Date;
      flushAfterMs?: number;
    },
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  record({
    queue,
    consumerGroup,
    dueAt,
  }: {
    queue: string;
    consumerGroup: string;
    dueAt: Date;
  }): void {
    const key = `${queue}\u0000${consumerGroup}`;
    const known = this.buffer.get(key);
    this.buffer.set(key, {
      queue,
      consumerGroup,
      count: (known?.count ?? 0) + 1,
      oldestDueAt: known && known.oldestDueAt < dueAt ? known.oldestDueAt : dueAt,
      lastSkippedAt: this.now(),
    });
    this.timer ??= setTimeout(
      () => void this.flush(),
      this.options.flushAfterMs ?? FLUSH_AFTER_MS,
    );
  }

  async list(): Promise<SkippedJobs[]> {
    return await this.options.store.list({
      since: new Date(this.now().getTime() - SHOW_FOR_MS),
    });
  }

  /** Log and store what was collected. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const collected = [...this.buffer.values()];
    this.buffer.clear();
    if (collected.length > 0) {
      const { store, logger } = this.options;
      const total = collected.reduce((sum, entry) => sum + entry.count, 0);
      logger.warn(
        `Did not run ${countLabel({ count: total, singular: "job" })} that waited too long to be acted on: ${collected
          .map(
            (entry) =>
              `${entry.count} of '${entry.consumerGroup}' (the oldest from ${entry.oldestDueAt.toISOString()})`,
          )
          .join(", ")}.`,
      );
      this.flushing = this.flushing.then(async () => {
        for (const skipped of collected) {
          try {
            await store.add({ skipped, now: this.now() });
          } catch (error) {
            logger.warn(
              `Could not count skipped jobs: ${extractErrorMessage(error)}`,
            );
          }
        }
      });
    }
    await this.flushing;
  }
}
