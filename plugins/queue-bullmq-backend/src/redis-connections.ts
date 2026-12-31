import Redis, { type RedisOptions } from "ioredis";
import type { Logger } from "@checkstack/common";
import type { BackendFactory, RedisQueueBackend } from "bullmq";
import type { BullMQConfig } from "./plugin";
import { MarkerReader, sharedReaderBackend } from "./marker-reader";
import { wakeKey } from "./keys";

/**
 * How long a lost connection may take to come back before operations fail. The
 * clock starts when it went down, not when an operation asks: after an outage of
 * this length every operation fails at once.
 */
const READY_TIMEOUT_MS = 5000;
/** The same connection problem is logged at most this often. */
const LOG_EVERY_MS = 60_000;

/** The connections one Redis server gets from this process. */
export interface RedisConnections {
  /**
   * For commands somebody waits for (enqueue, stats): fails when Redis is gone
   * instead of queueing the command until it is back.
   */
  producer: Redis;
  /** For the workers' background commands: retries for as long as it takes. */
  worker: Redis;
  /** For every BullMQ `Worker`: waits for jobs on the one shared connection. */
  workerBackend: BackendFactory<RedisQueueBackend>;
  /** Resolves when `producer` is usable; rejects quickly when it is not. */
  ensureReady: () => Promise<void>;
  /** Give the connections back; the last user closes them. */
  release: () => Promise<void>;
}

interface PoolEntry {
  users: number;
  /** Since when `producer` is not usable; `undefined` while it is. */
  downSince: number | undefined;
  lastError: Error | undefined;
  producer: Redis;
  worker: Redis;
  reader: MarkerReader;
}

function reconnectDelayMs(attempt: number): number {
  return Math.min(100 * 2 ** Math.min(attempt, 6), 5000);
}

function connectionOptions({
  config,
  role,
}: {
  config: BullMQConfig;
  role: "commands" | "jobs" | "wait";
}): RedisOptions {
  return {
    // Shown by `CLIENT LIST`.
    connectionName: `checkstack-queue:${role}`,
    host: config.host,
    port: config.port,
    password: config.password,
    db: config.db,
    connectTimeout: READY_TIMEOUT_MS,
    retryStrategy: reconnectDelayMs,
  };
}

/** Resolves when `producer` is ready, rejects once it was down for too long. */
async function waitUntilReady({ entry }: { entry: PoolEntry }): Promise<void> {
  const { producer } = entry;
  if (producer.status === "ready") return;
  const downFor = Date.now() - (entry.downSince ?? Date.now());
  const remainingMs = READY_TIMEOUT_MS - downFor;
  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(
      () => {
        producer.off("ready", onReady);
        reject(entry.lastError ?? new Error("Timed out connecting to Redis."));
      },
      Math.max(0, remainingMs),
    );
    producer.once("ready", onReady);
  });
}

/**
 * How many Redis connections a pod holds for all of its queues, however many
 * plugins it runs: commands, the workers' commands, and the blocking read.
 */
export const CONNECTIONS_PER_POD = 3;

/**
 * Shares {@link CONNECTIONS_PER_POD} Redis connections between all queues of one
 * backend instance (a platform has well over a hundred BullMQ queues). They
 * reconnect on their own, so a Redis restart never needs a restart of the
 * platform.
 */
export class RedisConnectionPool {
  private readonly entries = new Map<string, PoolEntry>();

  acquire({
    config,
    logger,
  }: {
    config: BullMQConfig;
    logger: Logger;
  }): RedisConnections {
    const key = JSON.stringify([
      config.host,
      config.port,
      config.db,
      config.password ?? null,
    ]);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = this.open({ config, logger });
      this.entries.set(key, entry);
    }
    const open = entry;
    open.users++;
    let released = false;
    return {
      producer: open.producer,
      worker: open.worker,
      workerBackend: sharedReaderBackend({ reader: open.reader }),
      ensureReady: () => waitUntilReady({ entry: open }),
      release: async () => {
        if (released) return;
        released = true;
        open.users--;
        if (open.users > 0) return;
        if (this.entries.get(key) === open) this.entries.delete(key);
        open.reader.close();
        for (const redis of [open.producer, open.worker]) {
          await (redis.status === "ready"
            ? redis.quit().catch(() => redis.disconnect())
            : redis.disconnect());
        }
      },
    };
  }

  private open({
    config,
    logger,
  }: {
    config: BullMQConfig;
    logger: Logger;
  }): PoolEntry {
    const producer = new Redis({
      ...connectionOptions({ config, role: "commands" }),
      maxRetriesPerRequest: 1,
    });
    const worker = new Redis({
      ...connectionOptions({ config, role: "jobs" }),
      maxRetriesPerRequest: null,
    });
    // A lost connection fails the read, which the reader repeats itself.
    const blocking = new Redis({
      ...connectionOptions({ config, role: "wait" }),
      maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false,
    });
    const entry: PoolEntry = {
      users: 0,
      downSince: Date.now(),
      lastError: undefined,
      producer,
      worker,
      reader: new MarkerReader({
        blocking,
        commands: producer,
        wakeKey: wakeKey({ keyPrefix: config.keyPrefix }),
      }),
    };
    let loggedAt = 0;
    const onError = (error: Error) => {
      const now = Date.now();
      if (now - loggedAt < LOG_EVERY_MS) return;
      loggedAt = now;
      logger.error(
        `Queue: no connection to Redis at ${config.host}:${config.port}: ${error.message}. Retrying.`,
      );
    };
    for (const redis of [producer, worker, blocking]) {
      redis.on("error", onError);
      // Every queue, worker and pending wait adds listeners to these.
      redis.setMaxListeners(10_000);
    }
    producer.on("error", (error: Error) => {
      entry.lastError = error;
    });
    producer.on("close", () => {
      entry.downSince ??= Date.now();
    });
    producer.on("ready", () => {
      entry.downSince = undefined;
      entry.lastError = undefined;
      loggedAt = 0;
    });
    return entry;
  }
}
