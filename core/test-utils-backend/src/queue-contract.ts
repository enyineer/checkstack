import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  QUEUE_MAX_PRIORITY,
  UnrecoverableJobError,
  type JobState,
  type Queue,
  type QueueJob,
  type QueuePlugin,
  type QueueStats,
} from "@checkstack/queue-api";
import { waitFor } from "./it/wait-for";
import { createMockLogger } from "./mock-logger";

/** One process that runs the backend. */
export interface QueueContractPod<Config> {
  plugin: QueuePlugin<Config>;
  config: Config;
}

/** The arguments of {@link describeQueueContract}. */
export interface QueueContractArgs<Config> {
  /** The backend's name in the test output. */
  name: string;
  /**
   * Start one pod: a NEW plugin object with its own connections. Pods created
   * with the same `storage` are one cluster and must share their jobs; a
   * different `storage` must share nothing (use it in a key prefix, a schema
   * name, ...). `concurrency` is how many jobs one group runs at a time.
   */
  createPod: (args: {
    storage: string;
    concurrency: number;
  }) => QueueContractPod<Config>;
  /** Delete what a test stored. Called with every `storage` that was used. */
  cleanup?: (args: { storage: string }) => Promise<void>;
  /** Do not run: the server the backend needs is not there. */
  skip?: boolean;
  /**
   * Set when the backend can shorten its delays (start delay, retry wait,
   * interval), to the factor it applies, so the suite waits less.
   * @default 1
   */
  delayScale?: number;
}

const TIMEOUT_MS = 40_000;

const noop = () => {};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const newStorage = () => `t${crypto.randomUUID().replaceAll("-", "")}`;

/** A handler that blocks until released. */
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { opened: promise, release: () => resolve() };
}

async function statOf<K extends keyof QueueStats>({
  queue,
  field,
}: {
  queue: Pick<Queue<unknown>, "getStats">;
  field: K;
}): Promise<QueueStats[K]> {
  const stats = await queue.getStats();
  return stats[field];
}

async function totalOf<T>(page: Promise<{ total: T }>): Promise<T> {
  const { total } = await page;
  return total;
}

/**
 * The guarantees of a queue backend as a test suite. Both backends of the
 * platform run it; run it against yours too (it is a plain `bun:test` suite):
 *
 * ```ts
 * import { describeQueueContract } from "@checkstack/test-utils-backend";
 * import { NatsQueuePlugin } from "./plugin";
 *
 * describeQueueContract({
 *   name: "NATS",
 *   skip: !process.env.CHECKSTACK_IT,
 *   createPod: ({ storage, concurrency }) => ({
 *     plugin: new NatsQueuePlugin(),
 *     config: { url: "nats://localhost:4222", stream: storage, concurrency },
 *   }),
 * });
 * ```
 *
 * Tests that need two pods run when the backend declares
 * `capabilities.distributed`.
 */
export function describeQueueContract<Config>({
  name,
  createPod,
  cleanup,
  skip = false,
  delayScale = 1,
}: QueueContractArgs<Config>): void {
  const capabilities = createPod({ storage: "probe", concurrency: 1 }).plugin
    .capabilities;
  const seconds = (value: number) => value * 1000 * delayScale;
  /** Long enough to notice a job that should not have come. */
  const settle = () => sleep(Math.max(150, seconds(0.4)));

  describe.skipIf(skip)(`${name}: queue contract`, () => {
    let storage: string;
    let usedStorage: Set<string>;
    let queues: Queue<unknown>[];

    beforeEach(() => {
      storage = newStorage();
      usedStorage = new Set([storage]);
      queues = [];
    });

    afterEach(async () => {
      await Promise.all(queues.map((queue) => queue.stop()));
      for (const used of usedStorage) await cleanup?.({ storage: used });
    }, TIMEOUT_MS);

    function open<T>({
      queue: queueName = "contract",
      concurrency = 5,
      in: where = storage,
    }: { queue?: string; concurrency?: number; in?: string } = {}): Queue<T> {
      usedStorage.add(where);
      const { plugin, config } = createPod({ storage: where, concurrency });
      const queue = plugin.createQueue<T>({
        name: queueName,
        config,
        logger: createMockLogger(),
      });
      queues.push(queue as Queue<unknown>);
      return queue;
    }

    /** Consume into an array. */
    async function collect<T>({
      queue,
      group,
      lifetime,
      maxRetries,
      onJob,
    }: {
      queue: Queue<T>;
      group: string;
      lifetime?: "shared" | "instance";
      maxRetries?: number;
      onJob?: (job: QueueJob<T>) => Promise<void>;
    }) {
      const jobs: QueueJob<T>[] = [];
      const subscription = await queue.consume({
        consumer: async (job) => {
          jobs.push(job);
          await onJob?.(job);
        },
        options: {
          consumerGroup: group,
          ...(lifetime ? { groupLifetime: lifetime } : {}),
          ...(maxRetries === undefined ? {} : { maxRetries }),
        },
      });
      return { jobs, data: () => jobs.map((job) => job.data), subscription };
    }

    const until = (predicate: () => boolean | Promise<boolean>) =>
      waitFor({ check: predicate, timeoutMs: TIMEOUT_MS / 2, intervalMs: 20 });

    const contract = (title: string, run: () => Promise<void>) =>
      it(title, run, TIMEOUT_MS);
    const cluster = capabilities.distributed ? contract : noop;

    describe("consumer groups", () => {
      contract("every group receives every job once", async () => {
        const queue = open<number>();
        const a = await collect({ queue, group: "plugin-a.cleanup" });
        const b = await collect({ queue, group: "plugin-b.cleanup" });
        const sent = Array.from({ length: 10 }, (_, index) => index);
        for (const data of sent) await queue.enqueue({ data });
        await until(() => a.jobs.length >= 10 && b.jobs.length >= 10);
        await settle();
        expect(a.data().toSorted((x, y) => x - y)).toEqual(sent);
        expect(b.data().toSorted((x, y) => x - y)).toEqual(sent);
      });

      contract("consumers of one group share its jobs", async () => {
        const queue = open<number>();
        const a = await collect({ queue, group: "workers" });
        const b = await collect({ queue, group: "workers" });
        for (let data = 0; data < 10; data++) await queue.enqueue({ data });
        await until(() => a.jobs.length + b.jobs.length >= 10);
        await settle();
        expect(a.jobs.length + b.jobs.length).toBe(10);
        expect(a.jobs.length).toBeGreaterThan(0);
        expect(b.jobs.length).toBeGreaterThan(0);
      });

      contract("queues with different names share nothing", async () => {
        const one = open<string>({ queue: "one" });
        const two = open<string>({ queue: "two" });
        const a = await collect({ queue: one, group: "g" });
        const b = await collect({ queue: two, group: "g" });
        await one.enqueue({ data: "for one" });
        await until(() => a.jobs.length > 0);
        await settle();
        expect(b.jobs).toHaveLength(0);
      });

      contract("different storage shares nothing", async () => {
        const mine = open<string>();
        const other = open<string>({ in: newStorage() });
        const a = await collect({ queue: mine, group: "g" });
        const b = await collect({ queue: other, group: "g" });
        await mine.enqueue({ data: "mine" });
        await until(() => a.jobs.length > 0);
        await settle();
        expect(b.jobs).toHaveLength(0);
      });

      contract("a group that registers later gets only later jobs", async () => {
        const queue = open<string>();
        const early = await collect({ queue, group: "early" });
        await queue.enqueue({ data: "first" });
        await until(() => early.jobs.length === 1);
        const late = await collect({ queue, group: "late" });
        await queue.enqueue({ data: "second" });
        await until(() => late.jobs.length > 0 && early.jobs.length === 2);
        await settle();
        expect(late.data()).toEqual(["second"]);
      });

      contract("holds jobs until the first group registers", async () => {
        const queue = open<string>();
        await queue.enqueue({ data: "held 1" });
        await queue.enqueue({ data: "held 2" });
        const stats = await queue.getStats();
        expect(stats.pending).toBe(2);
        const first = await collect({ queue, group: "first" });
        await until(() => first.jobs.length === 2);
        expect(first.data().toSorted()).toEqual(["held 1", "held 2"]);
      });

      contract("a delayed job reaches a group registered meanwhile", async () => {
        const queue = open<string>();
        const early = await collect({ queue, group: "early" });
        await queue.enqueue({ data: "later", options: { startDelay: 2 } });
        const late = await collect({ queue, group: "late" });
        await until(() => early.jobs.length === 1 && late.jobs.length === 1);
      });

      contract("group names may contain any character", async () => {
        const queue = open<string>();
        const names = ["a:b", "a%3Ab", "a.b/ä 1"];
        const groups = await Promise.all(
          names.map((group) => collect({ queue, group })),
        );
        await queue.enqueue({ data: "x" });
        await until(() => groups.every((group) => group.jobs.length > 0));
        await settle();
        expect(groups.map((group) => group.jobs.length)).toEqual([1, 1, 1]);
      });
    });

    describe("subscriptions", () => {
      contract("a closed shared group keeps its jobs", async () => {
        const queue = open<string>();
        const other = await collect({ queue, group: "other" });
        const first = await collect({ queue, group: "work" });
        await queue.enqueue({ data: "one" });
        await until(() => first.jobs.length === 1);
        await first.subscription.close();
        await queue.enqueue({ data: "two" });
        await until(() => other.jobs.length === 2);
        await settle();
        expect(first.jobs).toHaveLength(1);
        const second = await collect({ queue, group: "work" });
        await until(() => second.jobs.length === 1);
        expect(second.data()).toEqual(["two"]);
      });

      contract("deleteGroup forgets the group and its jobs", async () => {
        const queue = open<string>({ concurrency: 1 });
        const other = await collect({ queue, group: "other" });
        const block = gate();
        const first = await collect({
          queue,
          group: "work",
          onJob: () => block.opened,
        });
        await queue.enqueue({ data: "running" });
        await queue.enqueue({ data: "waiting" });
        await until(() => first.jobs.length === 1);
        await first.subscription.close({ deleteGroup: true });
        block.release();
        await until(async () => (await statOf({ queue: queue, field: "consumerGroups" })) === 1);
        await queue.enqueue({ data: "unseen" });
        await until(() => other.jobs.length === 3);
        await settle();
        const again = await collect({ queue, group: "work" });
        await queue.enqueue({ data: "new" });
        await until(() => again.jobs.length > 0);
        await settle();
        expect(first.data()).toEqual(["running"]);
        expect(again.data()).toEqual(["new"]);
      });

      contract("closing twice, then deleting, is fine", async () => {
        const queue = open<string>();
        const first = await collect({ queue, group: "work" });
        await first.subscription.close();
        await first.subscription.close();
        expect((await statOf({ queue: queue, field: "consumerGroups" }))).toBe(1);
        await first.subscription.close({ deleteGroup: true });
        await until(async () => (await statOf({ queue: queue, field: "consumerGroups" })) === 0);
      });

      contract("a handler can close its own subscription", async () => {
        const queue = open<string>();
        let finished = false;
        const own = await collect<string>({
          queue,
          group: "once",
          onJob: async () => {
            await own.subscription.close();
            finished = true;
          },
        });
        await queue.enqueue({ data: "only" });
        await until(() => finished);
        await queue.enqueue({ data: "ignored" });
        await settle();
        expect(own.jobs).toHaveLength(1);
      });
    });

    describe("jobs", () => {
      contract("carry the id, the priority and JSON data", async () => {
        const queue = open<unknown>();
        const { jobs } = await collect({ queue, group: "g" });
        const before = Date.now();
        const id = await queue.enqueue({
          data: { at: new Date(0), gone: undefined, nested: [1, { a: null }] },
          options: { priority: 7 },
        });
        await until(() => jobs.length === 1);
        const job = jobs[0]!;
        expect(job.id).toBe(id);
        expect(job.priority).toBe(7);
        expect(job.attempts).toBe(0);
        expect(job.timestamp.getTime()).toBeGreaterThanOrEqual(before - 1000);
        // Due at once. A queue may read the clock twice, so not to the millisecond.
        expect(Math.abs(job.dueAt.getTime() - job.timestamp.getTime())).toBeLessThan(1000);
        expect(job.data).toEqual({
          at: "1970-01-01T00:00:00.000Z",
          nested: [1, { a: null }],
        });
      });

      contract("groups cannot change each other's data", async () => {
        const queue = open<{ list: number[] }>();
        const a = await collect({
          queue,
          group: "a",
          onJob: async (job) => {
            job.data.list.push(99);
          },
        });
        const b = await collect({ queue, group: "b" });
        await queue.enqueue({ data: { list: [1] } });
        await until(() => a.jobs.length === 1 && b.jobs.length === 1);
        await settle();
        expect(b.data()).toEqual([{ list: [1] }]);
      });

      contract("startDelay holds a job back", async () => {
        const queue = open<string>();
        const { jobs } = await collect({ queue, group: "g" });
        const start = Date.now();
        await queue.enqueue({ data: "later", options: { startDelay: 2 } });
        const stats = await queue.getStats();
        expect([stats.pending, stats.delayed]).toEqual([0, 1]);
        await until(() => jobs.length === 1);
        expect(Date.now() - start).toBeGreaterThanOrEqual(seconds(2) * 0.9);
        // Due after the delay, and not later because it was picked up late.
        expect(jobs[0]!.dueAt.getTime() - jobs[0]!.timestamp.getTime()).toBe(
          seconds(2),
        );
      });

      contract("higher priority runs first, equal ones in order", async () => {
        const queue = open<string>({ concurrency: 1 });
        const block = gate();
        const { jobs, data } = await collect<string>({
          queue,
          group: "g",
          onJob: async (job) => {
            if (job.data === "blocker") await block.opened;
          },
        });
        await queue.enqueue({ data: "blocker", options: { priority: 1000 } });
        await until(() => jobs.length === 1);
        for (const [text, priority] of [
          ["default 1", undefined],
          ["low", 1],
          ["default 2", 0],
          ["high 1", 100],
          ["highest", QUEUE_MAX_PRIORITY],
          ["high 2", 100],
        ] as const) {
          await queue.enqueue({ data: text, options: { priority } });
        }
        await until(async () => (await statOf({ queue: queue, field: "pending" })) === 6);
        await settle();
        block.release();
        await until(() => jobs.length === 7);
        expect(data()).toEqual([
          "blocker",
          "highest",
          "high 1",
          "high 2",
          "low",
          "default 1",
          "default 2",
        ]);
      });
    });

    describe("retries", () => {
      contract("runs a failing job maxRetries + 1 times, then fails it", async () => {
        const queue = open<string>();
        const times: number[] = [];
        const failing = await collect({
          queue,
          group: "failing",
          maxRetries: 2,
          onJob: async () => {
            times.push(Date.now());
            throw new Error("nope");
          },
        });
        const healthy = await collect({ queue, group: "healthy" });
        await queue.enqueue({ data: "x" });
        await until(async () => (await statOf({ queue: queue, field: "failed" })) === 1);
        await settle();
        expect(failing.jobs.map((job) => job.attempts)).toEqual([0, 1, 2]);
        expect(new Set(failing.jobs.map((job) => job.id)).size).toBe(1);
        // 2 seconds, then 4.
        expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(seconds(2) * 0.9);
        expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(seconds(4) * 0.9);
        // The other group is done with the job and must not see it again.
        expect(healthy.jobs).toHaveLength(1);
        const { items } = await queue.listJobs({
          state: "failed",
          offset: 0,
          limit: 10,
        });
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
          state: "failed",
          consumerGroup: "failing",
          failedReason: "nope",
          attempts: 3,
        });
      });

      contract("a retry that succeeds completes the job", async () => {
        const queue = open<string>();
        const { jobs } = await collect({
          queue,
          group: "g",
          onJob: async (job) => {
            if (job.attempts === 0) throw new Error("once");
          },
        });
        await queue.enqueue({ data: "x" });
        await until(() => jobs.length === 1);
        await until(async () => (await statOf({ queue: queue, field: "delayed" })) === 1);
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 1);
        expect(jobs).toHaveLength(2);
        expect((await statOf({ queue: queue, field: "failed" }))).toBe(0);
      });

      contract("maxRetries 0 and an unrecoverable error run once", async () => {
        const queue = open<string>();
        const never = await collect({
          queue,
          group: "never",
          maxRetries: 0,
          onJob: async () => {
            throw new Error("nope");
          },
        });
        const unrecoverable = await collect({
          queue,
          group: "unrecoverable",
          onJob: async () => {
            throw new UnrecoverableJobError({ message: "bad payload" });
          },
        });
        await queue.enqueue({ data: "x" });
        await until(async () => (await statOf({ queue: queue, field: "failed" })) === 2);
        await sleep(seconds(2.5));
        expect(never.jobs).toHaveLength(1);
        expect(unrecoverable.jobs).toHaveLength(1);
      });
    });

    describe("deduplication by jobId", () => {
      contract("ignores an id that has yet to run, and runs one follow-up of a running one", async () => {
        const queue = open<string>();
        const block = gate();
        const { jobs, data } = await collect({
          queue,
          group: "g",
          onJob: async (job) => {
            if (job.data === "running") await block.opened;
            if (job.data === "retried" && job.attempts === 0) {
              throw new Error("once");
            }
          },
        });
        const options = { jobId: "wake:lock-1:system:42" };
        expect(await queue.enqueue({ data: "running", options })).toBe(
          options.jobId,
        );
        await until(() => jobs.length === 1);
        expect(jobs[0]!.id).toBe(options.jobId);
        for (const data of ["follow-up", "follow-up"]) {
          expect(await queue.enqueue({ data, options })).toBe(options.jobId);
        }
        await settle();
        expect(jobs).toHaveLength(1);
        block.release();
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 2);

        // Finished: the id is free.
        await queue.enqueue({ data: "retried", options });
        await until(async () => (await statOf({ queue: queue, field: "delayed" })) === 1);
        await queue.enqueue({ data: "ignored", options });
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 3);

        await queue.enqueue({
          data: "delayed",
          options: { ...options, startDelay: 1 },
        });
        await queue.enqueue({ data: "ignored", options });
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 4);
        await settle();
        expect(data()).toEqual([
          "running",
          "follow-up",
          "retried",
          "retried",
          "delayed",
        ]);
      });

      contract("any string is an id", async () => {
        const queue = open<string>();
        const { jobs } = await collect({ queue, group: "g" });
        const ids = ["1", "0", "a:b", "a:b:c", "a:b:c:d", "wait", "ä /%3A"];
        for (const jobId of ids) {
          await queue.enqueue({ data: jobId, options: { jobId } });
        }
        await until(() => jobs.length === ids.length);
        expect(jobs.map((job) => job.id).toSorted()).toEqual(ids.toSorted());
      });

      contract("each group deduplicates on its own", async () => {
        const queue = open<number>();
        const fast = await collect({ queue, group: "fast" });
        const slow = await collect({
          queue,
          group: "slow",
          onJob: async (job) => {
            if (job.attempts === 0) throw new Error("later");
          },
        });
        const options = { jobId: "same" };
        await queue.enqueue({ data: 1, options });
        await until(
          async () =>
            fast.jobs.length === 1 && (await statOf({ queue: queue, field: "delayed" })) === 1,
        );
        // "slow" still has to run the first one, "fast" is done with it.
        await queue.enqueue({ data: 2, options });
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 3);
        await settle();
        expect(fast.data()).toEqual([1, 2]);
        expect(slow.data()).toEqual([1, 1]);
      });
    });

    describe("recurring schedules", () => {
      contract("runs now, then each interval, once per group", async () => {
        const queue = open<string>();
        const a = await collect({ queue, group: "a" });
        const b = await collect({ queue, group: "b" });
        const start = Date.now();
        await queue.scheduleRecurring({
          data: "tick",
          options: { jobId: "every:second:1", intervalSeconds: 1 },
        });
        await until(() => a.jobs.length >= 3 && b.jobs.length >= 3);
        expect(Date.now() - start).toBeGreaterThanOrEqual(seconds(2) * 0.8);
        await queue.cancelRecurring({ jobId: "every:second:1" });
        await settle();
        const count = a.jobs.length;
        await sleep(seconds(1.5));
        expect(a.jobs.length).toBe(count);
        expect(b.jobs.length).toBe(count);
        expect(new Set(a.jobs.map((job) => job.id)).size).toBe(count);
      });

      contract("startDelay moves the first run", async () => {
        const queue = open<string>();
        const { jobs } = await collect({ queue, group: "g" });
        const start = Date.now();
        await queue.scheduleRecurring({
          data: "tick",
          options: { jobId: "s", intervalSeconds: 60, startDelay: 2 },
        });
        await until(() => jobs.length > 0);
        expect(Date.now() - start).toBeGreaterThanOrEqual(seconds(2) * 0.9);
      });

      contract("repeating a schedule changes the data, not the time", async () => {
        const queue = open<string>();
        const { data, jobs } = await collect({ queue, group: "g" });
        // Long enough that no second run comes in between, on a slow machine too.
        const schedule = { jobId: "s", intervalSeconds: 5 / delayScale };
        await queue.scheduleRecurring({ data: "old", options: schedule });
        await until(() => jobs.length === 1);
        const first = Date.now();
        for (let boot = 0; boot < 3; boot++) {
          await queue.scheduleRecurring({
            data: "new",
            options: { ...schedule, priority: 5 },
          });
        }
        expect(await queue.listRecurringJobs()).toEqual(["s"]);
        expect(await queue.getRecurringJobDetails({ jobId: "s" })).toMatchObject({
          jobId: "s",
          data: "new",
          intervalSeconds: 5 / delayScale,
          priority: 5,
        });
        // Repeating it fired nothing, and the next run keeps its time.
        await settle();
        expect(data()).toEqual(["old"]);
        await until(() => jobs.length > 1);
        expect(data()[1]).toBe("new");
        expect(Date.now() - first).toBeGreaterThan(4000);
      });

      contract("repeating a schedule while it is due loses no run", async () => {
        const queue = open<string>();
        const { jobs } = await collect({ queue, group: "g" });
        const options = { jobId: "s", cronPattern: "* * * * * *" };
        // Pods that boot at the moment a nightly job is due. A backend that
        // drops the due run each time never gets to the fourth.
        const start = Date.now();
        for (
          let data = 0;
          jobs.length < 4 && Date.now() - start < TIMEOUT_MS / 2;
          data++
        ) {
          await queue.scheduleRecurring({ data: String(data % 3), options });
          await sleep(2);
        }
        await queue.cancelRecurring({ jobId: "s" });
        const elapsedSeconds = (Date.now() - start) / 1000;
        expect(jobs.length).toBeGreaterThanOrEqual(4);
        // ... and none runs twice.
        expect(jobs.length).toBeLessThanOrEqual(Math.ceil(elapsedSeconds) + 1);
        expect(new Set(jobs.map((job) => job.id)).size).toBe(jobs.length);
      });

      contract("a new interval restarts the schedule", async () => {
        const queue = open<string>();
        const { data, jobs } = await collect({ queue, group: "g" });
        await queue.scheduleRecurring({
          data: "slow",
          options: { jobId: "s", intervalSeconds: 3600, startDelay: 1800 },
        });
        await settle();
        expect(jobs).toHaveLength(0);
        await queue.scheduleRecurring({
          data: "fast",
          options: { jobId: "s", intervalSeconds: 1800 },
        });
        await until(() => jobs.length === 1);
        expect(data()).toEqual(["fast"]);
        expect(await queue.listRecurringJobs()).toEqual(["s"]);
      });

      contract("reads a cron pattern in UTC unless told otherwise", async () => {
        const queue = open<string>();
        const next = async () => {
          const details = await queue.getRecurringJobDetails({ jobId: "s" });
          const at = details!.nextRunAt!;
          return {
            timezone: details!.timezone,
            time: `${at.getUTCHours()}:${at.getUTCMinutes()}`,
          };
        };

        await queue.scheduleRecurring({
          data: "tick",
          options: { jobId: "s", cronPattern: "0 3 * * *" },
        });
        expect(await next()).toEqual({ timezone: "UTC", time: "3:0" });

        // The same pattern in another zone is another schedule.
        await queue.scheduleRecurring({
          data: "tick",
          options: {
            jobId: "s",
            cronPattern: "0 3 * * *",
            timezone: "Asia/Kolkata",
          },
        });
        expect(await next()).toEqual({
          timezone: "Asia/Kolkata",
          time: "21:30",
        });

        for (const options of [
          { jobId: "bad", cronPattern: "0 3 * * *", timezone: "Nowhere/City" },
          { jobId: "bad", intervalSeconds: 60, timezone: "UTC" },
        ]) {
          await expect(
            // @ts-expect-error an interval takes no time zone
            queue.scheduleRecurring({ data: "tick", options }),
          ).rejects.toThrow();
        }
        await queue.cancelRecurring({ jobId: "s" });
      });

      contract("reads back intervals, cron patterns and unknown ids", async () => {
        const queue = open<{ a: null }>();
        const start = Date.now();
        await queue.scheduleRecurring({
          data: { a: null },
          options: { jobId: "s", intervalSeconds: 30, startDelay: 30 },
        });
        const interval = await queue.getRecurringJobDetails({ jobId: "s" });
        expect(interval).toMatchObject({ data: { a: null }, priority: 0 });
        expect(interval!.nextRunAt!.getTime()).toBeGreaterThan(start);

        await queue.scheduleRecurring({
          data: { a: null },
          options: { jobId: "s", cronPattern: "0 3 * * *" },
        });
        const cron = await queue.getRecurringJobDetails({ jobId: "s" });
        expect(cron?.cronPattern).toBe("0 3 * * *");
        expect(cron?.intervalSeconds).toBeUndefined();

        await expect(
          queue.scheduleRecurring({
            data: { a: null },
            options: { jobId: "bad", cronPattern: "not a pattern" },
          }),
        ).rejects.toThrow();

        await queue.cancelRecurring({ jobId: "s" });
        await queue.cancelRecurring({ jobId: "s" });
        expect(await queue.listRecurringJobs()).toEqual([]);
        expect(await queue.getRecurringJobDetails({ jobId: "s" })).toBeUndefined();
      });
    });

    describe("statistics", () => {
      contract("count each group's deliveries by state", async () => {
        const queue = open<string>({ concurrency: 1 });
        const block = gate();
        for (const group of ["a", "b"]) {
          await collect({ queue, group, onJob: () => block.opened });
        }
        for (const data of ["1", "2", "3"]) await queue.enqueue({ data });
        await queue.enqueue({ data: "4", options: { startDelay: 3600 } });
        await queue.scheduleRecurring({
          data: "5",
          options: { jobId: "s", intervalSeconds: 7200, startDelay: 7200 },
        });
        // A backend may bound its concurrency per queue or per group.
        await until(async () => {
          const { pending, processing } = await queue.getStats();
          return processing >= 1 && pending + processing === 6;
        });
        const busy = await queue.getStats();
        expect(busy).toMatchObject({
          delayed: 2,
          completed: 0,
          failed: 0,
          consumerGroups: 2,
          scope: capabilities.distributed ? "cluster" : "instance",
        });
        expect(await queue.getInFlightCount()).toBe(busy.processing);

        const list = async (state: JobState) =>
          await queue.listJobs({ state, offset: 0, limit: 100 });
        expect(await totalOf(list("active"))).toBe(busy.processing);
        expect(await totalOf(list("waiting"))).toBe(busy.pending);
        const delayed = await list("delayed");
        expect(delayed.total).toBe(2);
        expect(delayed.items.filter((job) => job.recurring)).toHaveLength(1);
        for (const job of delayed.items) {
          expect(job.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
        }
        const pending = await list("pending");
        // The schedule has its own list.
        expect(pending.total).toBe(busy.pending + 1);
        expect(pending.items.some((job) => job.recurring)).toBe(false);
        const scheduled = await list("scheduled");
        expect(scheduled.total).toBe(1);
        expect(scheduled.items[0]).toMatchObject({
          state: "scheduled",
          scheduleId: "s",
          recurring: true,
        });
        expect(scheduled.items[0]!.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
        expect(new Set(pending.items.map((job) => job.state))).toEqual(
          new Set(["waiting", "delayed"]),
        );
        const active = await list("active");
        expect(active.items[0]!.consumerGroup).toBeDefined();
        expect(active.items[0]!.attempts).toBe(1);

        block.release();
        await until(async () => (await statOf({ queue: queue, field: "completed" })) === 6);
        const page = await queue.listJobs({
          state: "completed",
          offset: 4,
          limit: 1,
        });
        expect(page.items).toHaveLength(1);
        expect(page.total).toBe(6);
        expect(page.hasMore).toBe(true);
        const { items: done } = await list("completed");
        const finished = done.map((job) => job.finishedAt!.getTime());
        expect(finished).toEqual(finished.toSorted((a, b) => b - a));
      });

      contract("lists waiting jobs oldest first", async () => {
        const queue = open<string>();
        const ids: string[] = [];
        for (const data of ["1", "2", "3"]) {
          ids.push(await queue.enqueue({ data }));
          await sleep(5);
        }
        const { items } = await queue.listJobs({
          state: "waiting",
          offset: 0,
          limit: 2,
        });
        expect(items.map((job) => job.id)).toEqual(ids.slice(0, 2));
      });
    });

    describe("stopping", () => {
      contract("waits for running handlers and refuses new work", async () => {
        const queue = open<string>();
        let finished = false;
        const { jobs } = await collect({
          queue,
          group: "g",
          onJob: async () => {
            await sleep(300);
            finished = true;
          },
        });
        await queue.enqueue({ data: "x" });
        await until(() => jobs.length === 1);
        await queue.stop();
        expect(finished).toBe(true);
        await expect(queue.enqueue({ data: "y" })).rejects.toThrow(/stopped/);
        await queue.stop();
      });
    });

    describe("moving to another backend", () => {
      contract("hands over waiting, delayed and retried jobs", async () => {
        const from = open<string>({ concurrency: 1 });
        const block = gate();
        const failing = await collect({
          queue: from,
          group: "failing",
          maxRetries: 3,
          onJob: async () => {
            throw new Error("try later");
          },
        });
        await collect({
          queue: from,
          group: "watch",
          lifetime: "instance",
          onJob: () => block.opened,
        });
        await from.enqueue({ data: "retried", options: { priority: 9 } });
        await until(() => failing.jobs.length === 1);
        await until(async () => (await statOf({ queue: from, field: "delayed" })) === 1);
        await failing.subscription.close();
        await from.enqueue({ data: "waiting", options: { jobId: "a:b:c:d" } });
        await from.enqueue({ data: "delayed", options: { startDelay: 3600 } });
        await from.scheduleRecurring({
          data: "never moved here",
          options: { jobId: "s", intervalSeconds: 7200, startDelay: 7200 },
        });
        await until(async () => (await statOf({ queue: from, field: "delayed" })) === 3);
        await settle();

        const to = open<string>({ in: newStorage() });
        block.release();
        const moving = Date.now();
        const moved = await from.movePending({
          receive: (job) => to.importPending({ job }),
        });
        // "retried" and "waiting" of the shared group, and "delayed".
        expect(moved).toBe(3);
        // The retry may have come due on the way.
        const arrived = await to.getStats();
        expect(arrived.pending + arrived.delayed).toBe(3);
        expect(arrived.delayed).toBeGreaterThanOrEqual(1);

        // The group has no consumer there yet; its jobs wait for it, and the
        // caller's id still deduplicates.
        const attempts = new Map<string, number | undefined>();
        const taken = await collect({
          queue: to,
          group: "failing",
          onJob: async (job) => {
            attempts.set(job.data, job.attempts);
          },
        });
        await until(() => taken.jobs.length === 2);
        await settle();
        expect(taken.data().toSorted()).toEqual(["retried", "waiting"]);
        expect(attempts.get("retried")).toBe(1);
        expect(attempts.get("waiting")).toBe(0);
        // The move and the retry do not make a job look younger.
        for (const job of taken.jobs) {
          expect(job.dueAt.getTime()).toBeLessThan(moving);
        }
        expect(taken.jobs.find((job) => job.data === "retried")!.priority).toBe(9);
        expect(taken.jobs.find((job) => job.data === "waiting")!.id).toBe("a:b:c:d");
        const { items } = await to.listJobs({
          state: "delayed",
          offset: 0,
          limit: 10,
        });
        expect(items).toHaveLength(1);
        const dueIn = items[0]!.nextRunAt!.getTime() - Date.now();
        expect(dueIn).toBeGreaterThan(seconds(3600) * 0.9);
        expect(dueIn).toBeLessThanOrEqual(seconds(3600));
      });
    });

    describe("connection test", () => {
      contract("succeeds against a working backend", async () => {
        const outcome = await open().testConnection();
        expect(outcome.ok).toBe(true);
      });
    });

    describe("several pods", () => {
      cluster("a shared group runs a job on one pod", async () => {
        const pods = [open<number>(), open<number>()] as const;
        const a = await collect({ queue: pods[0], group: "work" });
        const b = await collect({ queue: pods[1], group: "work" });
        for (let data = 0; data < 40; data++) {
          await pods[data % 2]!.enqueue({ data });
        }
        await until(() => a.jobs.length + b.jobs.length >= 40);
        await settle();
        expect(
          [...a.data(), ...b.data()].toSorted((x, y) => x - y),
        ).toEqual(Array.from({ length: 40 }, (_, index) => index));
      });

      cluster("an instance group per pod is a broadcast", async () => {
        const pods = [open<number>(), open<number>()] as const;
        const a = await collect({
          queue: pods[0],
          group: "watch.pod-1",
          lifetime: "instance",
        });
        const b = await collect({
          queue: pods[1],
          group: "watch.pod-2",
          lifetime: "instance",
        });
        for (let data = 0; data < 10; data++) {
          await pods[data % 2]!.enqueue({ data });
        }
        await until(() => a.jobs.length >= 10 && b.jobs.length >= 10);
        await settle();
        expect([a.jobs.length, b.jobs.length]).toEqual([10, 10]);
        // A pod that stops leaves the cluster; nothing waits for it.
        await pods[0].stop();
        expect((await statOf({ queue: pods[1], field: "consumerGroups" }))).toBe(1);
      });

      cluster("a schedule every pod sets up runs once per tick", async () => {
        const pods = [open<string>(), open<string>()] as const;
        const work = await Promise.all(
          pods.map((queue) => collect({ queue, group: "work" })),
        );
        const watch = await Promise.all(
          pods.map((queue, index) =>
            collect({ queue, group: `watch.${index}`, lifetime: "instance" }),
          ),
        );
        await Promise.all(
          pods.map((queue) =>
            queue.scheduleRecurring({
              data: "tick",
              options: { jobId: "s", intervalSeconds: 1 },
            }),
          ),
        );
        await until(() => watch[0]!.jobs.length >= 3);
        await pods[0].cancelRecurring({ jobId: "s" });
        await settle();
        const ticks = watch[0]!.jobs.map((job) => job.id).toSorted();
        expect(new Set(ticks).size).toBe(ticks.length);
        expect(watch[1]!.jobs.map((job) => job.id).toSorted()).toEqual(ticks);
        expect(
          work.flatMap((group) => group.jobs.map((job) => job.id)).toSorted(),
        ).toEqual(ticks);
      });

      cluster("a producer without a consumer reaches the other pod", async () => {
        const producer = open<string>();
        const consumer = open<string>();
        const { jobs } = await collect({ queue: consumer, group: "g" });
        await producer.enqueue({ data: "x" });
        await until(() => jobs.length === 1);
      });

      const survives = capabilities.persistent ? cluster : () => {};
      survives("jobs wait for the group while no pod runs", async () => {
        const before = open<string>();
        const first = await collect({ queue: before, group: "work" });
        await before.enqueue({ data: "seen" });
        await until(() => first.jobs.length === 1);
        await before.stop();
        const producer = open<string>();
        await producer.enqueue({ data: "while away" });
        await producer.stop();
        const after = open<string>();
        const second = await collect({ queue: after, group: "work" });
        await until(() => second.jobs.length === 1);
        await settle();
        expect(second.data()).toEqual(["while away"]);
      });

      cluster("two pods that move their jobs hand each over once", async () => {
        const pods = [open<number>(), open<number>()] as const;
        for (let data = 0; data < 30; data++) {
          await pods[0].enqueue({
            data,
            options: data % 3 === 0 ? { startDelay: 3600 } : {},
          });
        }
        const received: number[] = [];
        const counts = await Promise.all(
          pods.map((queue) =>
            queue.movePending({
              receive: async (job) => {
                received.push(job.data);
              },
            }),
          ),
        );
        expect(counts[0]! + counts[1]!).toBe(30);
        expect(received.toSorted((a, b) => a - b)).toEqual(
          Array.from({ length: 30 }, (_, index) => index),
        );
      });
    });
  });
}
