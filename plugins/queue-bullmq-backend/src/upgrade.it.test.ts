/**
 * Upgrading a deployment whose Redis was written by an older release. The
 * fixtures are the keys the BullMQ backend of v0.149.0 (BullMQ 5) and
 * v1.0.0-rc.18 (BullMQ 6) really left behind: finished, failed, waiting,
 * prioritized and delayed jobs, two schedules, and a job whose pod was killed
 * while it ran. Nothing but starting the new version may be needed.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { Queue, QueueJob } from "@checkstack/queue-api";
import { createMockLogger, waitFor } from "@checkstack/test-utils-backend";
import { Worker } from "bullmq";
import path from "node:path";
import { z } from "zod";
import { BullMQPlugin } from "./plugin";
import {
  deleteRedisKeys,
  itRedis,
  redisKeys,
  withRedis,
} from "./redis-test-support";
import type { BullMQTimings } from "./timings";

const fixtureSchema = z.object({
  capturedAt: z.number(),
  entries: z.array(
    z.discriminatedUnion("type", [
      z.object({ key: z.string(), type: z.literal("string"), value: z.string() }),
      z.object({
        key: z.string(),
        type: z.literal("hash"),
        value: z.record(z.string(), z.string()),
      }),
      z.object({
        key: z.string(),
        type: z.enum(["list", "set", "zset"]),
        value: z.array(z.string()),
      }),
    ]),
  ),
});

/** BullMQ stores a delayed job's due time in the upper bits of its score. */
const SCORE_UNIT = 0x1000;

/** Write the fixture as if the old platform had stopped a moment ago. */
async function restoreFixture({
  version,
  keyPrefix,
}: {
  version: string;
  keyPrefix: string;
}): Promise<void> {
  const file = path.join(
    import.meta.dir,
    `../../../test-fixtures/queue-bullmq/redis-${version}.json`,
  );
  const { capturedAt, entries } = fixtureSchema.parse(await Bun.file(file).json());
  const shift = Date.now() - capturedAt;
  // A delayed job's due time is stored twice: as its score, and as its timestamp
  // plus its delay. Both move, or an old fixture reads as overdue.
  const moved = new Set(
    entries.flatMap(({ key, type, value }) =>
      type === "zset" && key.endsWith(":delayed")
        ? value
            .filter((entry, index) => index % 2 === 0 && !entry.startsWith("repeat:"))
            .map((id) => `${key.slice(0, -"delayed".length)}${id}`)
        : [],
    ),
  );
  await withRedis(async (redis) => {
    for (const { key: relative, type, value } of entries) {
      const key = `${keyPrefix}${relative}`;
      if (type === "string") await redis.set(key, value);
      else if (type === "hash") {
        await redis.hset(
          key,
          moved.has(relative)
            ? { ...value, timestamp: String(Number(value.timestamp) + shift) }
            : value,
        );
      }
      else if (type === "list") await redis.rpush(key, ...value);
      else if (type === "set") await redis.sadd(key, ...value);
      else {
        for (let index = 0; index < value.length; index += 2) {
          const member = value[index]!;
          let score = Number(value[index + 1]);
          // The ids of recurring runs contain their time, so those stay: the
          // platform was off when they were due.
          if (relative.endsWith(":delayed") && !member.startsWith("repeat:")) {
            score += shift * SCORE_UNIT;
          }
          await redis.zadd(key, score, member);
        }
      }
    }
  });
}

type Data = { n: string };
const NAMES = [
  "colons",
  "custom",
  "prio-5",
  "prio-900",
  "soon",
  "wait-1",
  "wait-2",
  "wait-3",
];

describe.skipIf(!process.env.CHECKSTACK_IT).each(["v0.149.0", "v1.0.0-rc.18"])(
  "upgrade from %s",
  (version) => {
    let keyPrefix: string;
    let queues: Queue<Data>[];

    beforeEach(async () => {
      keyPrefix = `it-up-${crypto.randomUUID()}:`;
      queues = [];
      await restoreFixture({ version, keyPrefix });
    });
    afterEach(async () => {
      await Promise.all(queues.map((queue) => queue.stop()));
      await deleteRedisKeys({ start: keyPrefix });
    });

    function open({
      name = "upgrade",
      prefix = keyPrefix,
      timings,
    }: {
      name?: string;
      prefix?: string;
      timings?: Partial<BullMQTimings>;
    } = {}) {
      const plugin = new BullMQPlugin({
        namespace: "",
        timings: { backlogSettleMs: 300, ...timings },
      });
      const queue = plugin.createQueue<Data>({
        name,
        config: { ...itRedis(), db: 0, keyPrefix: prefix, concurrency: 5 },
        logger: createMockLogger(),
      });
      queues.push(queue);
      return queue;
    }

    async function collect({
      queue,
      group,
    }: {
      queue: Queue<Data>;
      group: string;
    }) {
      const jobs: QueueJob<Data>[] = [];
      await queue.consume({
        consumer: async (job) => {
          jobs.push(job);
        },
        options: { consumerGroup: group },
      });
      return {
        jobs,
        once: () =>
          jobs.map((job) => job.data.n).filter((n) => n !== "tick").toSorted(),
        ticks: () => jobs.filter((job) => job.data.n === "tick").length,
      };
    }

    it("delivers every queued job exactly once to every group", async () => {
      const queue = open();
      const a = await collect({ queue, group: "a" });
      const b = await collect({ queue, group: "b" });
      await waitFor({
        check: () => a.once().length >= NAMES.length && b.once().length >= NAMES.length,
      });
      // The schedule was due while the platform was off, and goes on.
      await waitFor({ check: () => a.ticks() >= 2 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(a.once()).toEqual(NAMES);
      expect(b.once()).toEqual(NAMES);
      expect(a.jobs.find((job) => job.data.n === "colons")!.id).toBe("a:b:c");
      expect(a.jobs.find((job) => job.data.n === "prio-900")!.priority).toBe(900);

      // Failed jobs stay on record, the far timer keeps waiting.
      const stats = await queue.getStats();
      expect(stats.failed).toBe(2);
      const failed = await queue.listJobs({ state: "failed", offset: 0, limit: 9 });
      expect(failed.items.map((job) => job.failedReason)).toEqual([
        "old failure",
        "old failure",
      ]);
      const delayed = await queue.listJobs({ state: "delayed", offset: 0, limit: 9 });
      const timer = delayed.items.find((job) => job.id === "timer-hour")!;
      expect(timer.nextRunAt!.getTime()).toBeGreaterThan(0);
      // ... and still deduplicates by the id it was given.
      await queue.enqueue({ data: { n: "duplicate" }, options: { jobId: "timer-hour" } });
      // An id a finished job kept blocked is free.
      await queue.enqueue({ data: { n: "reused" }, options: { jobId: "reused-id" } });
      await waitFor({ check: () => a.once().includes("reused") });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(a.once()).not.toContain("duplicate");
    }, 30_000);

    it("takes over the schedules without adding runs", async () => {
      const queue = open();
      expect((await queue.listRecurringJobs()).toSorted()).toEqual([
        "check:c1:s1:prod",
        "nightly",
      ]);
      expect(
        await queue.getRecurringJobDetails({ jobId: "check:c1:s1:prod" }),
      ).toMatchObject({ data: { n: "tick" }, intervalSeconds: 2, priority: 3 });
      expect(
        await queue.getRecurringJobDetails({ jobId: "nightly" }),
      ).toMatchObject({ data: { n: "cron" }, cronPattern: "0 3 1 1 *" });

      const { ticks } = await collect({ queue, group: "a" });
      await waitFor({ check: () => ticks() >= 1 });
      const start = Date.now();
      const before = ticks();
      for (let boot = 0; boot < 3; boot++) {
        await queue.scheduleRecurring({
          data: { n: "tick" },
          options: { jobId: "check:c1:s1:prod", intervalSeconds: 2 },
        });
      }
      await waitFor({ check: () => ticks() >= before + 2 });
      const elapsed = (Date.now() - start) / 2000;
      expect(ticks() - before).toBeLessThanOrEqual(Math.ceil(elapsed) + 1);
      expect(await queue.listRecurringJobs()).toHaveLength(2);
    }, 30_000);

    it("runs the job whose pod was killed", async () => {
      const queue = open({
        name: "upgrade-crash",
        timings: { stalledIntervalMs: 300, lockDurationMs: 1000 },
      });
      const { once } = await collect({ queue, group: "a" });
      await waitFor({ check: () => once().length > 0 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(once()).toEqual(["was-running"]);
    }, 30_000);

    it("shares the work with a pod of the old release, each job once", async () => {
      // What an old pod does: a plain worker on the inbox, finished jobs kept.
      const old: string[] = [];
      const oldPod = new Worker<Data>(
        "upgrade",
        async (job) => {
          old.push(job.data.n);
          await new Promise((resolve) => setTimeout(resolve, 5));
        },
        {
          connection: { ...itRedis(), db: 0 },
          prefix: keyPrefix,
          concurrency: 2,
        },
      );
      const queue = open({ timings: { backlogSettleMs: 1 } });
      const { once } = await collect({ queue, group: "a" });
      const sent = Array.from({ length: 100 }, (_, index) => `new-${index}`);
      for (const n of sent) await queue.enqueue({ data: { n } });
      const expected = [...NAMES, ...sent].toSorted();
      const all = () =>
        [...once(), ...old.filter((n) => n !== "tick")].toSorted();
      await waitFor({ check: () => all().length >= expected.length });
      await oldPod.close();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(all()).toEqual(expected);
      expect(old.length).toBeGreaterThan(0);
      expect(once().length).toBeGreaterThan(0);
    }, 30_000);

    it("cleans up what the old release left behind", async () => {
      const queue = open({
        timings: { housekeepingDelayMs: 300, housekeepingIntervalMs: 60_000 },
      });
      const { once } = await collect({ queue, group: "a" });
      const kept = [":upgrade:4", ":upgrade:5"]; // failed, less than a week ago
      await waitFor({ check: () => once().length >= NAMES.length });
      await waitFor({
        check: async () => {
          const keys = await redisKeys({ start: `${keyPrefix}:upgrade:` });
          const jobs = keys
            .map((key) => key.slice(keyPrefix.length))
            .filter((key) => /^:upgrade:(\d+|custom-id|a:b:c|reused-id|timer-soon|completed)$/.test(key));
          return JSON.stringify(jobs.toSorted()) === JSON.stringify(kept);
        },
      });
    }, 30_000);

    it("moves to another backend when the administrator switches", async () => {
      const queue = open();
      const target = open({ prefix: `${keyPrefix}target:` });
      for (const jobId of await queue.listRecurringJobs()) {
        await queue.cancelRecurring({ jobId });
      }
      const { once } = await collect({ queue: target, group: "a" });
      const moved = await queue.movePending({
        receive: (job) => target.importPending({ job }),
      });
      expect(moved).toBe(NAMES.length + 1);
      await waitFor({ check: () => once().length >= NAMES.length });
      expect(once()).toEqual(NAMES);
      const { items } = await target.listJobs({ state: "delayed", offset: 0, limit: 9 });
      expect(items.map((job) => job.id)).toEqual(["timer-hour"]);
      const left = await queue.getStats();
      expect([left.pending, left.delayed]).toEqual([0, 0]);
    }, 30_000);
  },
);
