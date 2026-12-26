/**
 * Jobs and events that an old release left in Redis weeks ago, delivered through
 * the real event bus and job runner. Until 1.0 every restart ran the queues in
 * memory, so what was in Redis stayed there. Nobody may be told about it now,
 * and nothing may be started by it, but data still has to be cleaned up.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { z } from "zod";
import { OUTWARD_STALE_AFTER_SECONDS } from "../core/backend-api/src/index";
import { defineHook } from "../core/common/src/index";
import type { Queue, QueueManager, SkippedJobs } from "../core/queue-api/src/index";
import { createMockLogger, waitFor } from "../core/test-utils-backend/src/index";
import { createPluginJobs } from "../core/backend/src/plugin-manager/plugin-jobs";
import { EventBus } from "../core/backend/src/services/event-bus";
import { SkippedJobsRecorder } from "../core/backend/src/services/skipped-jobs";
import { BullMQPlugin } from "../plugins/queue-bullmq-backend/src/plugin";
import {
  deleteRedisKeys,
  itRedis,
} from "../plugins/queue-bullmq-backend/src/redis-test-support";
import { restoreFixture } from "../plugins/queue-bullmq-backend/src/upgrade-fixture";

const DAY = 86_400_000;
const payload = z.object({ n: z.string() });
/** What the fixture holds besides a job that is due in an hour and schedules. */
const DUE = ["colons", "custom", "prio-5", "prio-900", "soon", "wait-1", "wait-2", "wait-3"];

describe.skipIf(!process.env.CHECKSTACK_IT).each(["v0.149.0", "v1.0.0-rc.18"])(
  "what %s left in the queue",
  (version) => {
    let keyPrefix: string;
    let queues: Queue<unknown>[];
    let counted: SkippedJobs[];
    let recorder: SkippedJobsRecorder;
    let queueManager: QueueManager;

    beforeEach(() => {
      keyPrefix = `it-stale-${crypto.randomUUID()}:`;
      queues = [];
      counted = [];
      recorder = new SkippedJobsRecorder({
        store: {
          add: async ({ skipped }) => void counted.push(skipped),
          list: async () => counted,
        },
        logger: createMockLogger(),
        flushAfterMs: 60_000,
      });
      const plugin = new BullMQPlugin({ namespace: "", timings: { backlogSettleMs: 300 } });
      const byName = new Map<string, Queue<unknown>>();
      queueManager = {
        getQueue: (name: string) => {
          const known = byName.get(name);
          if (known) return known;
          const queue = plugin.createQueue<unknown>({
            name,
            config: { ...itRedis(), db: 0, keyPrefix, concurrency: 5 },
            logger: createMockLogger(),
          });
          queues.push(queue);
          byName.set(name, queue);
          return queue;
        },
        labelJobs: () => {},
        recordSkippedJob: (args: Parameters<QueueManager["recordSkippedJob"]>[0]) =>
          recorder.record(args),
      } as unknown as QueueManager;
    });
    afterEach(async () => {
      await recorder.flush();
      await Promise.all(queues.map((queue) => queue.stop()));
      await deleteRedisKeys({ start: keyPrefix });
    });

    async function subscribe() {
      const notified: string[] = [];
      const cleaned: string[] = [];
      const bus = new EventBus(queueManager, createMockLogger());
      // The recorded queues are named after the id the hook had then.
      const hook = defineHook({ plugin: { pluginId: "test" }, id: "upgrade", legacyIds: ["upgrade"], payload });
      await bus.subscribe({
        pluginId: "p",
        hook,
        listener: async ({ n }) => void notified.push(n),
        options: { mode: "work-queue", workerGroup: "notify", staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS },
      });
      await bus.subscribe({
        pluginId: "p",
        hook,
        listener: async ({ n }) => void cleaned.push(n),
        options: { mode: "work-queue", workerGroup: "clean-up", staleAfterSeconds: "never" },
      });
      const without = (list: string[]) =>
        list.filter((n) => n !== "tick" && n !== "cron").toSorted();
      return { notified: () => without(notified), cleaned: () => without(cleaned) };
    }

    it("three weeks old: nobody is told, the cleanup still runs, and it is counted", async () => {
      await restoreFixture({ version, keyPrefix, ageMs: 21 * DAY });
      const { notified, cleaned } = await subscribe();
      // The timer was due in an hour then, so it is long overdue as well.
      await waitFor({ check: () => cleaned().length >= DUE.length + 1, timeoutMs: 20_000 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(cleaned()).toEqual([...DUE, "hour"].toSorted());
      expect(notified()).toEqual([]);
      await recorder.flush();
      const [skipped] = counted.filter((entry) => entry.consumerGroup === "p.notify");
      expect(skipped!.count).toBeGreaterThanOrEqual(DUE.length + 1);
      expect(Date.now() - skipped!.oldestDueAt.getTime()).toBeGreaterThan(20 * DAY);
      expect(counted.some((entry) => entry.consumerGroup === "p.clean-up")).toBe(false);
    }, 40_000);

    it("a few minutes old, a normal upgrade: everything is delivered to everybody", async () => {
      await restoreFixture({ version, keyPrefix, ageMs: 10 * 60_000 });
      const { notified, cleaned } = await subscribe();
      await waitFor({
        check: () => notified().length >= DUE.length && cleaned().length >= DUE.length,
        timeoutMs: 20_000,
      });
      expect(notified()).toEqual(DUE);
      expect(cleaned()).toEqual(DUE);
    }, 40_000);

    it("a worker skips them the same way", async () => {
      await restoreFixture({ version, keyPrefix, ageMs: 21 * DAY });
      const ran: string[] = [];
      const jobs = createPluginJobs({
        pluginId: "p",
        queueManager,
        getLogger: async () => createMockLogger(),
      });
      const worker = jobs.registerWorker({
        id: "send",
        label: "Run send",
        names: { queue: "upgrade", group: "send" },
        staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
        payload,
        handler: async ({ data }) => void ran.push(data.n),
      });
      await jobs.activate();
      await worker.enqueue({ data: { n: "new" } });
      await waitFor({ check: () => ran.includes("new"), timeoutMs: 20_000 });
      await waitFor({
        check: async () => (await worker.queue.getStats()).pending === 0,
        timeoutMs: 20_000,
      });
      expect(ran.filter((n) => n !== "tick" && n !== "cron")).toEqual(["new"]);
    }, 40_000);
  },
);
