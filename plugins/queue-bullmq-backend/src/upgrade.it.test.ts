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
import { BullMQPlugin } from "./plugin";
import {
  deleteRedisKeys,
  itRedis,
  redisKeys,
} from "./redis-test-support";
import type { BullMQTimings } from "./timings";
import { restoreFixture } from "./upgrade-fixture";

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
/**
 * What the two schedules of the fixture send. The yearly one ("0 3 1 1 *") was
 * due on 1 January 2027: since then it is overdue and rightly runs once.
 */
const SCHEDULED = new Set(["tick", "cron"]);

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
          jobs
            .map((job) => job.data.n)
            .filter((n) => !SCHEDULED.has(n))
            .toSorted(),
        yearly: () => jobs.filter((job) => job.data.n === "cron").length,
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
      // An overdue schedule is made up for once, not once per missed time.
      const overdue = Date.now() >= Date.UTC(2027, 0, 1, 3) ? 1 : 0;
      expect([a.yearly(), b.yearly()]).toEqual([overdue, overdue]);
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

    it("gives a queued job to every group when two pods start together", async () => {
      const pods = [open(), open()];
      // The first pod has registered one of its two groups when the second starts.
      const a = [await collect({ queue: pods[0]!, group: "a" })];
      a.push(await collect({ queue: pods[1]!, group: "a" }));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const b = [await collect({ queue: pods[0]!, group: "b" })];
      b.push(await collect({ queue: pods[1]!, group: "b" }));
      const got = (group: typeof a) =>
        group.flatMap((pod) => pod.once()).toSorted();
      await waitFor({
        check: () => got(a).length >= NAMES.length && got(b).length >= NAMES.length,
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(got(a)).toEqual(NAMES);
      expect(got(b)).toEqual(NAMES);
    }, 30_000);

    it("gives a queued job to every group after a boot that died halfway", async () => {
      const dead = open();
      await collect({ queue: dead, group: "a" });
      await dead.stop();
      const queue = open();
      const a = await collect({ queue, group: "a" });
      await new Promise((resolve) => setTimeout(resolve, 150));
      const b = await collect({ queue, group: "b" });
      await waitFor({
        check: () => a.once().length >= NAMES.length && b.once().length >= NAMES.length,
      });
      expect(a.once()).toEqual(NAMES);
      expect(b.once()).toEqual(NAMES);
      // Everything is handed out: the next pod starts at once.
      expect(await redisKeys({ start: `${keyPrefix}:upgrade:held-jobs` })).toEqual([]);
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
        [...once(), ...old.filter((n) => !SCHEDULED.has(n))].toSorted();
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
