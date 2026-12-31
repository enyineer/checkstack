import { describe, expect, it } from "bun:test";
import type {
  ConsumeOptions,
  PendingJob,
  Queue,
  QueueConsumer,
  RecurringJobDetails,
  ScheduleRecurringOptions,
} from "@checkstack/queue-api";
import { createMockQueueManager } from "@checkstack/test-utils-backend";
import { QueueProxy } from "./queue-proxy";

/** What outlives a queue handle, as Redis does. */
class Storage {
  id = crypto.randomUUID();
  schedules = new Map<string, RecurringJobDetails<string>>();
  waiting: string[] = [];
  lose() {
    this.id = crypto.randomUUID();
    this.schedules.clear();
  }
}

/** A queue whose `stop` waits for its running handlers, as the contract says. */
function openQueue(storage: Storage) {
  const running = new Set<Promise<void>>();
  const consumers = new Map<string, QueueConsumer<string>>();
  let stopped = false;
  const assertOpen = () => {
    if (stopped) throw new Error("Queue has been stopped");
  };
  const drain = async () => {
    consumers.clear();
    await Promise.all(running);
  };
  const queue: Queue<string> & { deliver: (data: string) => void; groups: () => string[] } = {
    ...createMockQueueManager().getQueue<string>("mock"),
    groups: () => [...consumers.keys()],
    /** Start a handler, as a worker does. */
    deliver: (data) => {
      for (const consumer of consumers.values()) {
        const now = new Date();
        const run = consumer({
          id: data,
          data,
          priority: 0,
          timestamp: now,
          dueAt: now,
          attempts: 0,
        });
        running.add(run);
        void run.finally(() => running.delete(run));
      }
    },
    enqueue: async ({ data }) => {
      assertOpen();
      storage.waiting.push(data);
      return data;
    },
    consume: async ({
      consumer,
      options,
    }: {
      consumer: QueueConsumer<string>;
      options: ConsumeOptions;
    }) => {
      assertOpen();
      consumers.set(options.consumerGroup, consumer);
      return { close: async () => void consumers.delete(options.consumerGroup) };
    },
    scheduleRecurring: async ({
      data,
      options,
    }: {
      data: string;
      options: ScheduleRecurringOptions;
    }) => {
      assertOpen();
      const { jobId, cronPattern, intervalSeconds, startDelay } = options;
      storage.schedules.set(
        jobId,
        cronPattern === undefined
          ? {
              jobId,
              data,
              intervalSeconds: intervalSeconds ?? 0,
              nextRunAt: new Date(Date.now() + (startDelay ?? 0) * 1000),
            }
          : { jobId, data, cronPattern, timezone: options.timezone },
      );
      return jobId;
    },
    cancelRecurring: async ({ jobId }) => {
      assertOpen();
      storage.schedules.delete(jobId);
    },
    listRecurringJobs: async () => [...storage.schedules.keys()],
    getRecurringJobDetails: async ({ jobId }) => storage.schedules.get(jobId),
    storageId: async () => storage.id,
    movePending: async ({ receive }) => {
      await drain();
      let moved = 0;
      for (const data of storage.waiting.splice(0)) {
        const now = new Date();
        const job: PendingJob<string> = {
          id: data,
          deduplicate: false,
          data,
          priority: 0,
          dueAt: now,
          timestamp: now,
          attempts: 0,
        };
        await receive(job);
        moved++;
      }
      return moved;
    },
    importPending: async ({ job }) => {
      assertOpen();
      storage.waiting.push(job.data);
    },
    stop: async () => {
      await drain();
      stopped = true;
    },
  };
  return queue;
}

const hourly = { jobId: "hourly", intervalSeconds: 3600 };

describe("switching while a handler runs that uses its own queue", () => {
  for (const sameStorage of [true, false]) {
    it(`finishes the handler and the switch (${sameStorage ? "same" : "other"} storage)`, async () => {
      const from = new Storage();
      const to = sameStorage ? from : new Storage();
      const proxy = new QueueProxy<string>({ name: "steps" });
      const old = openQueue(from);
      await proxy.attach({ queue: old });
      const gate = Promise.withResolvers<void>();
      const handled: string[] = [];
      await proxy.consume({
        consumer: async ({ data }) => {
          await gate.promise;
          await proxy.enqueue({ data: `after ${data}` });
          await proxy.scheduleRecurring({ data: "x", options: hourly });
          await proxy.cancelRecurring({ jobId: "hourly" });
          handled.push(data);
        },
        options: { consumerGroup: "g" },
      });
      old.deliver("page");

      const next = openQueue(to);
      const switching = proxy.replaceDelegate({ create: () => next, sameStorage });
      // Others are not kept waiting for the handler either.
      await proxy.enqueue({ data: "new page" });
      expect(next.groups()).toEqual(["g"]);
      gate.resolve();
      expect((await switching).warnings).toEqual([]);
      expect(handled).toEqual(["page"]);
      expect(to.waiting.toSorted()).toEqual(["after page", "new page"]);
      expect(to.schedules.size).toBe(0);
      await proxy.stop();
    });
  }

  it("does not wait for a handler without end, and moves its queue when it ends", async () => {
    const [from, to] = [new Storage(), new Storage()];
    const proxy = new QueueProxy<string>({ name: "steps", drainLimitMs: 20 });
    const old = openQueue(from);
    await proxy.attach({ queue: old });
    const gate = Promise.withResolvers<void>();
    await proxy.consume({
      consumer: () => gate.promise,
      options: { consumerGroup: "g" },
    });
    old.deliver("long");
    from.waiting.push("waits");
    const { warnings } = await proxy.replaceDelegate({
      create: () => openQueue(to),
      sameStorage: false,
    });
    expect(warnings).toHaveLength(1);
    expect(to.waiting).toEqual([]);
    gate.resolve();
    await Bun.sleep(5);
    expect(to.waiting).toEqual(["waits"]);
    await proxy.stop();
  });

  it("starts a group of this process only after the old queue removed it", async () => {
    const storage = new Storage();
    const proxy = new QueueProxy<string>({ name: "events" });
    const old = openQueue(storage);
    await proxy.attach({ queue: old });
    const gate = Promise.withResolvers<void>();
    await proxy.consume({
      consumer: () => gate.promise,
      options: { consumerGroup: "work" },
    });
    await proxy.consume({
      consumer: async () => {},
      options: { consumerGroup: "pod", groupLifetime: "instance" },
    });
    old.deliver("job");
    const next = openQueue(storage);
    const switching = proxy.replaceDelegate({ create: () => next, sameStorage: true });
    await Bun.sleep(1);
    expect(next.groups()).toEqual(["work"]);
    gate.resolve();
    await switching;
    await Bun.sleep(1);
    expect(next.groups()).toEqual(["work", "pod"]);
    await proxy.stop();
  });

  it("keeps a schedule that is changed or canceled while it moves", async () => {
    const [from, to] = [new Storage(), new Storage()];
    const proxy = new QueueProxy<string>({ name: "checks" });
    const old = openQueue(from);
    await proxy.attach({ queue: old });
    for (const jobId of ["changed", "canceled", "moved"]) {
      await proxy.scheduleRecurring({ data: "old", options: { jobId, intervalSeconds: 60 } });
    }
    const read = old.getRecurringJobDetails;
    let first = true;
    old.getRecurringJobDetails = async (args) => {
      if (first) {
        first = false;
        await proxy.scheduleRecurring({
          data: "new",
          options: { jobId: "changed", intervalSeconds: 5 },
        });
        await proxy.cancelRecurring({ jobId: "canceled" });
      }
      return await read(args);
    };
    await proxy.replaceDelegate({ create: () => openQueue(to), sameStorage: false });
    expect([...to.schedules.values()]).toEqual([
      expect.objectContaining({ jobId: "changed", data: "new", intervalSeconds: 5 }),
      expect.objectContaining({ jobId: "moved", data: "old", intervalSeconds: 60 }),
    ]);
    expect(from.schedules.size).toBe(0);
    await proxy.stop();
  });
});

describe("watchSchedules", () => {
  async function pod(storage: Storage) {
    const proxy = new QueueProxy<string>({ name: "checks" });
    await proxy.attach({ queue: openQueue(storage) });
    return proxy;
  }

  it("restores what the storage held when it lost its data", async () => {
    const storage = new Storage();
    const [a, b] = [await pod(storage), await pod(storage)];
    await a.scheduleRecurring({ data: "a", options: hourly });
    await a.scheduleRecurring({ data: "gone", options: { jobId: "deleted", intervalSeconds: 60 } });
    await b.scheduleRecurring({
      data: "b",
      options: {
        jobId: "nightly",
        cronPattern: "0 3 * * *",
        timezone: "Europe/Berlin",
      },
    });
    await b.cancelRecurring({ jobId: "deleted" });
    await Bun.sleep(2);
    expect(await a.watchSchedules()).toBe(0);
    const before = structuredClone(storage.schedules);

    storage.lose();
    expect(await a.watchSchedules()).toBe(2);
    // The one the other instance deleted stays away, theirs comes back.
    expect([...storage.schedules.keys()].toSorted()).toEqual(["hourly", "nightly"]);
    expect(storage.schedules.get("nightly")).toEqual(before.get("nightly"));
    const nextRun = storage.schedules.get("hourly")?.nextRunAt?.getTime() ?? 0;
    expect(nextRun - Date.now()).toBeGreaterThan(3_500_000);
    expect(await a.watchSchedules()).toBe(0);
  });

  it("does not bring back a schedule that was removed on purpose", async () => {
    const storage = new Storage();
    const [a, b] = [await pod(storage), await pod(storage)];
    await a.scheduleRecurring({ data: "a", options: hourly });
    await a.watchSchedules();
    await b.cancelRecurring({ jobId: "hourly" });
    expect(await a.watchSchedules()).toBe(0);
    expect(storage.schedules.size).toBe(0);
  });

  it("tries again after a restore that failed half way", async () => {
    const storage = new Storage();
    const queue = openQueue(storage);
    const proxy = new QueueProxy<string>({ name: "checks" });
    await proxy.attach({ queue });
    await proxy.scheduleRecurring({ data: "a", options: hourly });
    await proxy.watchSchedules();
    storage.lose();
    const { scheduleRecurring } = queue;
    queue.scheduleRecurring = async () => {
      throw new Error("still starting");
    };
    await expect(proxy.watchSchedules()).rejects.toThrow("still starting");
    queue.scheduleRecurring = scheduleRecurring;
    expect(await proxy.watchSchedules()).toBe(1);
  });
});
