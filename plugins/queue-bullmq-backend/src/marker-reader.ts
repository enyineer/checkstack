import Redis from "ioredis";
import {
  createRedisBackend,
  type BackendFactory,
  type RedisQueueBackend,
} from "bullmq";
import { SECOND } from "./timings";

/** How long one blocking read lasts when nothing happens. */
const BLOCK_SECONDS = 10;
/** A read that takes this much longer is stuck: the connection is dead. */
const STUCK_GRACE_MS = 2 * SECOND;
const noop = () => {};

/** Wait before reading again when Redis cannot be reached. */
const RETRY_MS = SECOND;

/** What BullMQ puts into a queue's marker set to wake a worker. */
export interface QueueMarker {
  member: string;
  /** 0: a job is ready. Otherwise the time the next delayed job is due. */
  score: number;
}

interface Waiter {
  resolve: (marker: QueueMarker | null) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Put a marker back that this process took but has no use for, so another pod
 * gets it. Only while the queue has jobs: a deleted queue must not come back.
 */
const PUT_BACK = `
if redis.call("EXISTS", KEYS[2]) + redis.call("EXISTS", KEYS[3]) + redis.call("EXISTS", KEYS[4]) > 0 then
  redis.call("ZADD", KEYS[1], "NX", ARGV[1], ARGV[2])
end`;

/**
 * Waits for work on ALL queues of a process with ONE Redis connection.
 *
 * An idle BullMQ worker blocks on its queue's marker set (`BZPOPMIN`), and as
 * the command blocks the connection, every worker opens one of its own: about
 * 300 for a platform with all plugins, per pod. But `BZPOPMIN` takes many keys.
 * So this blocks on the markers of all idle workers at once and hands each
 * marker to the worker it is for.
 *
 * Nothing is lost between two reads: a marker stays in Redis until it is read.
 * A worker that starts to wait while a read is running, for a key the read does
 * not cover, ends the read through `wakeKey` so the next one covers it.
 */
export class MarkerReader {
  private readonly waiters = new Map<string, Waiter[]>();
  /** The keys of the running read. */
  private reading: ReadonlySet<string> | undefined;
  private wakeSent = false;
  private looping = false;
  private closed = false;

  constructor(
    private readonly options: {
      /** Only this class uses it: it is blocked nearly all the time. */
      blocking: Redis;
      commands: Redis;
      /** Unique to this process. */
      wakeKey: string;
    },
  ) {}

  /** Resolves to null after `seconds`. */
  wait({ key, seconds }: { key: string; seconds: number }): {
    marker: Promise<QueueMarker | null>;
    cancel: () => void;
  } {
    let cancel = noop;
    const marker = new Promise<QueueMarker | null>((resolve, reject) => {
      if (this.closed) {
        reject(new Error("Connection is closed."));
        return;
      }
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          if (this.forget({ key, waiter })) resolve(null);
        }, seconds * SECOND),
      };
      cancel = () => {
        // What BullMQ's own blocking connection says when a worker closes it.
        if (this.forget({ key, waiter })) {
          reject(new Error("Connection is closed."));
        }
      };
      // At the end: Redis serves the first key that has something, and a busy
      // queue must not keep the others waiting.
      const others = this.waiters.get(key) ?? [];
      this.waiters.delete(key);
      this.waiters.set(key, [...others, waiter]);
      this.cover({ key });
    });
    return { marker, cancel: () => cancel() };
  }

  private forget({ key, waiter }: { key: string; waiter: Waiter }): boolean {
    clearTimeout(waiter.timer);
    const waiting = this.waiters.get(key);
    if (!waiting?.includes(waiter)) return false;
    if (waiting.length === 1) this.waiters.delete(key);
    else this.waiters.set(key, waiting.filter((other) => other !== waiter));
    return true;
  }

  private cover({ key }: { key: string }): void {
    if (!this.looping) {
      this.looping = true;
      void this.loop();
      return;
    }
    if (!this.reading || this.reading.has(key) || this.wakeSent) return;
    this.wakeSent = true;
    const { commands, wakeKey } = this.options;
    commands
      .multi()
      .zadd(wakeKey, 0, "wake")
      .pexpire(wakeKey, BLOCK_SECONDS * SECOND)
      .exec()
      // Then the read ends on its own, and the worker looks for itself anyway.
      .catch(() => {});
  }

  private async loop(): Promise<void> {
    // Many workers start to wait in the same moment; one read covers them.
    await new Promise((resolve) => setTimeout(resolve, 1));
    while (!this.closed && this.waiters.size > 0) {
      const keys = [...this.waiters.keys()];
      this.reading = new Set(keys);
      this.wakeSent = false;
      try {
        const reply = await this.read({ keys });
        this.reading = undefined;
        if (reply) this.deliver(reply);
      } catch {
        this.reading = undefined;
        if (this.closed) break;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
    this.looping = false;
  }

  private async read({
    keys,
  }: {
    keys: string[];
  }): Promise<{ key: string; marker: QueueMarker } | undefined> {
    const { blocking, wakeKey } = this.options;
    let stuck: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = await Promise.race([
        blocking.bzpopmin(wakeKey, ...keys, BLOCK_SECONDS),
        new Promise<never>((_, reject) => {
          stuck = setTimeout(
            () => {
              // Half-open: Redis is gone and nobody said so.
              blocking.disconnect(true);
              reject(new Error("The blocking read did not return."));
            },
            BLOCK_SECONDS * SECOND + STUCK_GRACE_MS,
          );
        }),
      ]);
      if (!reply) return undefined;
      const [key, member, score] = reply;
      if (key === wakeKey) return undefined;
      return { key, marker: { member, score: Number.parseInt(score, 10) } };
    } finally {
      clearTimeout(stuck);
    }
  }

  private deliver({ key, marker }: { key: string; marker: QueueMarker }): void {
    const waiter = this.waiters.get(key)?.[0];
    if (waiter) {
      this.forget({ key, waiter });
      waiter.resolve(marker);
      return;
    }
    // Its worker is busy or was closed since the read began.
    const queue = key.slice(0, -"marker".length);
    this.options.commands
      .eval(
        PUT_BACK,
        4,
        key,
        `${queue}wait`,
        `${queue}prioritized`,
        `${queue}delayed`,
        marker.score,
        marker.member,
      )
      // Lost, then: idle workers look for jobs every few seconds as well.
      .catch(() => {});
  }

  close(): void {
    this.closed = true;
    for (const waiting of this.waiters.values()) {
      for (const { timer, reject } of waiting) {
        clearTimeout(timer);
        reject(new Error("Connection is closed."));
      }
    }
    this.waiters.clear();
    this.options.blocking.disconnect();
  }
}

/**
 * BullMQ's Redis backend for a `Worker`, without a blocking connection of its
 * own: it waits through `reader`.
 */
export function sharedReaderBackend({
  reader,
}: {
  reader: MarkerReader;
}): BackendFactory<RedisQueueBackend> {
  return (name, options) => {
    const backend = createRedisBackend(name, options);
    let cancel = noop;
    return Object.assign(backend, {
      waitForJob: async (seconds: number) => {
        const wait = reader.wait({ key: backend.keys.marker!, seconds });
        cancel = wait.cancel;
        return await wait.marker;
      },
      // The worker closes, and must not take another job.
      disconnectBlocking: async () => cancel(),
      reconnectBlocking: async () => {},
    });
  };
}
