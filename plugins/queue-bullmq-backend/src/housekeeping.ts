import { extractErrorMessage, type Logger } from "@checkstack/common";
import { Queue as BullQueue } from "bullmq";
import type { BullMQConfig } from "./plugin";
import { KEEP_FAILED } from "./bullmq-queue";
import { GroupRegistry } from "./group-registry";
import {
  groupQueueName,
  groupQueuePrefix,
  groupRegistryKey,
  heldJobsKey,
  housekeepingLockKey,
  queueIndexKey,
} from "./keys";
import type { RedisConnectionPool, RedisConnections } from "./redis-connections";
import { SECOND, type BullMQTimings } from "./timings";

const CLEAN_BATCH = 1000;
const SCAN_BATCH = 1000;

/**
 * Keeps Redis from growing, without anybody having to look after it:
 *
 * - Releases before 1.0 never removed a finished job. Their queues are today's
 *   inboxes, whose jobs the router removes itself, so every completed job found
 *   in an inbox is a leftover and goes. Failed ones stay listed for a week.
 * - A queue no pod opened for a month (its plugin is gone, or a release renamed
 *   it) is deleted with its schedules and groups.
 *
 * One pod does the work at a time, each interval. Everything is idempotent, so
 * a pod that dies half way changes nothing.
 */
export class QueueHousekeeping {
  private readonly redis: RedisConnections;
  private readonly startedAt = Date.now();
  /** The queues this process has open, with how many handles each. */
  private readonly open = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly options: {
      config: BullMQConfig;
      logger: Logger;
      pool: RedisConnectionPool;
      timings: BullMQTimings;
    },
  ) {
    this.redis = options.pool.acquire(options);
    this.schedule({ ms: options.timings.housekeepingDelayMs });
  }

  opened({ name }: { name: string }): void {
    this.open.set(name, (this.open.get(name) ?? 0) + 1);
  }

  /** Resolves to true when no queue is open anymore. */
  closed({ name }: { name: string }): boolean {
    const handles = (this.open.get(name) ?? 1) - 1;
    if (handles > 0) this.open.set(name, handles);
    else this.open.delete(name);
    return this.open.size === 0;
  }

  private schedule({ ms }: { ms: number }): void {
    this.timer = setTimeout(() => {
      this.running = this.run()
        .catch((error: unknown) => {
          this.options.logger.debug(
            `Queue housekeeping failed: ${extractErrorMessage(error)}`,
          );
        })
        .finally(() => {
          this.running = undefined;
          if (!this.stopped) {
            this.schedule({ ms: this.options.timings.housekeepingIntervalMs });
          }
        });
    }, ms);
    this.timer.unref?.();
  }

  private async run(): Promise<void> {
    const { config, timings } = this.options;
    const { keyPrefix } = config;
    await this.redis.ensureReady();
    const { producer } = this.redis;
    const indexKey = queueIndexKey({ keyPrefix });

    const [seconds] = await producer.time();
    const now = Number(seconds) * SECOND;
    if (this.open.size > 0) {
      await producer.hset(
        indexKey,
        Object.fromEntries([...this.open.keys()].map((name) => [name, now])),
      );
    }
    // Half an interval: whichever pod comes first in the next round takes it.
    const mine = await producer.set(
      housekeepingLockKey({ keyPrefix }),
      "1",
      "PX",
      Math.max(1, Math.floor(timings.housekeepingIntervalMs / 2)),
      "NX",
    );
    if (mine !== "OK") return;

    const index = await producer.hgetall(indexKey);
    for (const name of await this.findQueues()) {
      if (this.stopped) return;
      const lastOpened = Number(index[name] ?? Number.NaN);
      if (Number.isNaN(lastOpened)) {
        // Written by an older release: its month starts now.
        await producer.hsetnx(indexKey, name, now);
      }
      const unused =
        !this.open.has(name) &&
        Date.now() - this.startedAt >= timings.settledAfterMs &&
        now - lastOpened >= timings.unusedQueueMs;
      await (unused
        ? this.deleteQueue({ name, indexKey })
        : this.removeFinishedJobs({ name }));
    }
  }

  /** Every inbox below the key prefix, known to this release or not. */
  private async findQueues(): Promise<string[]> {
    const start = `${this.options.config.keyPrefix}:`;
    const end = ":meta";
    // Escape what SCAN would read as a pattern.
    const pattern = `${start.replaceAll(/[*?[\]\\]/g, String.raw`\$&`)}*${end}`;
    const names = new Set<string>();
    let cursor = "0";
    do {
      const [next, keys] = await this.redis.producer.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        SCAN_BATCH,
      );
      for (const key of keys) {
        const name = key.slice(start.length, -end.length);
        // A colon: a group queue, or the queue of a namespaced instance.
        if (name.length > 0 && !name.includes(":")) names.add(name);
      }
      cursor = next;
    } while (cursor !== "0" && !this.stopped);
    return [...names];
  }

  private async withQueue<R>({
    name,
    prefix,
    work,
  }: {
    name: string;
    prefix: string;
    work: (queue: BullQueue) => Promise<R>;
  }): Promise<R> {
    const queue = new BullQueue(name, {
      connection: this.redis.producer,
      prefix,
      skipVersionCheck: true,
      skipMetasUpdate: true,
    });
    queue.on("error", () => {});
    try {
      return await work(queue);
    } finally {
      await queue.close();
    }
  }

  private async removeFinishedJobs({ name }: { name: string }): Promise<void> {
    await this.withQueue({
      name,
      prefix: this.options.config.keyPrefix,
      work: async (queue) => {
        for (const { state, graceMs } of [
          { state: "completed" as const, graceMs: 0 },
          { state: "failed" as const, graceMs: KEEP_FAILED.age * SECOND },
        ]) {
          for (;;) {
            if (this.stopped) return;
            const removed = await queue.clean(graceMs, CLEAN_BATCH, state);
            if (removed.length < CLEAN_BATCH) break;
            // Each batch is one script that blocks Redis for everybody.
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        }
      },
    });
  }

  private async deleteQueue({
    name,
    indexKey,
  }: {
    name: string;
    indexKey: string;
  }): Promise<void> {
    const { keyPrefix } = this.options.config;
    this.options.logger.info(
      `Deleting queue '${name}' from Redis: nothing used it for a long time.`,
    );
    const registryKey = groupRegistryKey({ keyPrefix, queueName: name });
    const registry = new GroupRegistry({
      redis: this.redis.producer,
      key: registryKey,
    });
    for (const { group } of await registry.list()) {
      await this.withQueue({
        name: groupQueueName({ group }),
        prefix: groupQueuePrefix({ keyPrefix, queueName: name }),
        work: (queue) => queue.obliterate({ force: true }),
      });
    }
    await this.withQueue({
      name,
      prefix: keyPrefix,
      work: (queue) => queue.obliterate({ force: true }),
    });
    await this.redis.producer.del(
      registryKey,
      heldJobsKey({ keyPrefix, queueName: name }),
    );
    await this.redis.producer.hdel(indexKey, name);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.running;
    await this.redis.release();
  }
}
