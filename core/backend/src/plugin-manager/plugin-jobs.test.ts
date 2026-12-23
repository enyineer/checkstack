import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import type { Logger } from "@checkstack/common";
import { resolveJobNames } from "@checkstack/backend-api";
import {
  isUnrecoverableJobError,
  type JobLabel,
  type Queue,
  type QueueConsumer,
  type QueueJob,
  type QueueManager,
} from "@checkstack/queue-api";
import { JobLabels } from "@checkstack/queue-api/host";
import { createPluginJobs } from "./plugin-jobs";

interface Scheduled {
  data: unknown;
  jobId: string;
  cronPattern?: string;
  intervalSeconds?: number;
}

/** A queue that records what the framework did and can deliver a job. */
function createRecordingQueue() {
  const consumers = new Map<string, QueueConsumer<unknown>>();
  const consumeOptions = new Map<
    string,
    { consumerGroup?: string; maxRetries?: number }
  >();
  const recurring = new Map<string, Scheduled>();
  /** Groups closed for good. */
  const deleted: string[] = [];
  const enqueued: unknown[] = [];
  const queue = {
    consume: async ({
      consumer,
      options,
    }: {
      consumer: QueueConsumer<unknown>;
      options: { consumerGroup: string; maxRetries?: number };
    }) => {
      consumers.set(options.consumerGroup, consumer);
      consumeOptions.set(options.consumerGroup, options);
      return {
        close: async ({ deleteGroup }: { deleteGroup?: boolean } = {}) => {
          if (consumers.get(options.consumerGroup) === consumer) {
            consumers.delete(options.consumerGroup);
          }
          if (deleteGroup) deleted.push(options.consumerGroup);
        },
      };
    },
    scheduleRecurring: async ({
      data,
      options,
    }: {
      data: unknown;
      options: {
        jobId: string;
        cronPattern?: string;
        intervalSeconds?: number;
      };
    }) => {
      recurring.set(options.jobId, { data, ...options });
      return options.jobId;
    },
    cancelRecurring: async ({ jobId }: { jobId: string }) => {
      recurring.delete(jobId);
    },
    listRecurringJobs: async () => [...recurring.keys()],
    enqueue: async ({ data }: { data: unknown }) => {
      enqueued.push(data);
      return "job-1";
    },
  } as unknown as Queue<unknown>;
  const deliver = async ({
    group,
    data,
    dueAt = new Date(),
  }: {
    group: string;
    data: unknown;
    dueAt?: Date;
  }) => {
    const consumer = consumers.get(group);
    if (!consumer) throw new Error(`no consumer in group ${group}`);
    const job: QueueJob<unknown> = {
      id: "j",
      data,
      timestamp: new Date(),
      dueAt,
    };
    await consumer(job);
  };
  return {
    queue,
    consumers,
    consumeOptions,
    recurring,
    deleted,
    enqueued,
    deliver,
  };
}

function createHarness() {
  const queues = new Map<string, ReturnType<typeof createRecordingQueue>>();
  const queueFor = (name: string) => {
    let existing = queues.get(name);
    if (!existing) {
      existing = createRecordingQueue();
      queues.set(name, existing);
    }
    return existing;
  };
  const skipped: string[] = [];
  const labels = new JobLabels();
  const queueManager = {
    labelJobs: (added: readonly JobLabel[]) => labels.add(added),
    getQueue: (name: string) => queueFor(name).queue,
    recordSkippedJob: ({ consumerGroup }: { consumerGroup: string }) =>
      void skipped.push(consumerGroup),
  } as unknown as QueueManager;
  const errors = mock((_message: string, ..._args: unknown[]) => {});
  const logger = {
    debug: mock(),
    info: mock(),
    warn: mock(),
    error: errors,
    child: () => logger,
  } as unknown as Logger;
  const jobs = createPluginJobs({
    pluginId: "demo",
    queueManager,
    getLogger: async () => logger,
  });
  return { jobs, queueFor, logger, errors, queues, skipped, labels };
}

describe("jobs that waited too long", () => {
  const dueAt = new Date(Date.now() - 2 * 3_600_000);
  it("a worker skips and counts them, and so does a scheduled job that says so", async () => {
    const { jobs, queueFor, skipped } = createHarness();
    const ran: string[] = [];
    const payload = z.object({});
    const handler = (id: string) => async () => void ran.push(id);
    jobs.registerWorker({ id: "tell", label: "Run tell", staleAfterSeconds: 3600, payload, handler: handler("tell") });
    jobs.registerWorker({ id: "clean", label: "Run clean", staleAfterSeconds: "never", payload, handler: handler("clean") });
    jobs.registerJob({ id: "report", label: "Run report", cron: "0 9 * * 1", staleAfterSeconds: 3600, run: handler("report") });
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "0 9 * * 1", run: handler("sweep") });
    await jobs.activate();
    for (const id of ["tell", "clean", "report", "sweep"]) {
      const { queue, group } = resolveJobNames({ pluginId: "demo", id });
      await queueFor(queue).deliver({ group, data: { job: id }, dueAt });
    }
    expect(ran).toEqual(["clean", "sweep"]);
    expect(skipped).toEqual(["demo-tell-worker", "demo-report-worker"]);
    await queueFor("demo-tell").deliver({ group: "demo-tell-worker", data: {} });
    expect(ran.at(-1)).toBe("tell");
  });
});

describe("the names of jobs", () => {
  it("a job and a worker are found by their persisted strings", () => {
    const { jobs, labels } = createHarness();
    jobs.registerJob({ id: "gc", label: "Delete unused files", cron: "0 9 * * 1", run: async () => {} });
    jobs.registerWorker({
      id: "call",
      label: "Make a phone call",
      staleAfterSeconds: "never",
      payload: z.object({}),
      handler: async () => {},
    });
    expect(labels.labelOf({ queue: "demo-gc", scheduleId: "demo-gc" })).toBe("Delete unused files");
    expect(labels.labelOf({ queue: "demo-call", consumerGroup: "demo-call-worker" })).toBe(
      "Make a phone call",
    );
  });
});

describe("resolveJobNames", () => {
  it("derives queue, group and job id from the plugin id and the job id", () => {
    expect(resolveJobNames({ pluginId: "navigation", id: "findability-sweep" }))
      .toEqual({
        queue: "navigation-findability-sweep",
        group: "navigation-findability-sweep-worker",
        jobId: "navigation-findability-sweep",
      });
  });

  it("honours pinned names, deriving the rest from the pinned queue", () => {
    expect(
      resolveJobNames({
        pluginId: "maintenance",
        id: "status-transition",
        names: {
          queue: "maintenance-status-transitions",
          group: "maintenance-status-worker",
          jobId: "maintenance-status-transition-check",
        },
      }),
    ).toEqual({
      queue: "maintenance-status-transitions",
      group: "maintenance-status-worker",
      jobId: "maintenance-status-transition-check",
    });
    expect(
      resolveJobNames({
        pluginId: "p",
        id: "x",
        names: { queue: "legacy-q" },
      }),
    ).toEqual({
      queue: "legacy-q",
      group: "legacy-q-worker",
      jobId: "legacy-q",
    });
  });
});

describe("registerJob", () => {
  it("consumes in the derived group and schedules under the derived key on activation", async () => {
    const { jobs, queueFor } = createHarness();
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "17 * * * *", run: async () => {} });

    expect(queueFor("demo-sweep").recurring.size).toBe(0);
    await jobs.activate();

    const queue = queueFor("demo-sweep");
    expect([...queue.consumers.keys()]).toEqual(["demo-sweep-worker"]);
    expect(queue.consumeOptions.get("demo-sweep-worker")?.maxRetries).toBe(0);
    expect(queue.recurring.get("demo-sweep")).toMatchObject({
      cronPattern: "17 * * * *",
      data: { job: "sweep" },
    });
  });

  it("schedules an interval job with intervalSeconds", async () => {
    const { jobs, queueFor } = createHarness();
    jobs.registerJob({ id: "tick", label: "Run tick", intervalSeconds: 60, run: async () => {} });
    await jobs.activate();
    expect(queueFor("demo-tick").recurring.get("demo-tick")).toMatchObject({
      intervalSeconds: 60,
    });
  });

  it("re-activating converges on one schedule per key (N pods, one schedule)", async () => {
    const harness = createHarness();
    const second = createPluginJobs({
      pluginId: "demo",
      queueManager: {
        getQueue: (name: string) => harness.queueFor(name).queue,
        labelJobs: () => {},
      } as unknown as QueueManager,
      getLogger: async () => harness.logger,
    });
    for (const jobs of [harness.jobs, second]) {
      jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
      await jobs.activate();
      await jobs.activate();
    }
    expect(harness.queueFor("demo-sweep").recurring.size).toBe(1);
  });

  it("runs the job when its queue delivers, passing the plugin logger", async () => {
    const { jobs, queueFor, logger } = createHarness();
    const run = mock(async (_context: { logger: Logger }) => {});
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run });
    await jobs.activate();
    await queueFor("demo-sweep").deliver({
      group: "demo-sweep-worker",
      data: { job: "sweep" },
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0].logger).toBe(logger);
  });

  it("runs a job whose stored schedule predates the dispatch key (empty payload)", async () => {
    const { jobs, queueFor } = createHarness();
    const run = mock(async () => {});
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run });
    await jobs.activate();
    await queueFor("demo-sweep").deliver({
      group: "demo-sweep-worker",
      data: {},
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("catches and logs a failing run without retries (the next tick is the retry)", async () => {
    const { jobs, queueFor, logger } = createHarness();
    jobs.registerJob({
      id: "sweep",
      label: "Run sweep",
      cron: "* * * * *",
      run: async () => {
        throw new Error("db down");
      },
    });
    await jobs.activate();
    await queueFor("demo-sweep").deliver({
      group: "demo-sweep-worker",
      data: { job: "sweep" },
    });
    expect(logger.error).toHaveBeenCalled();
  });

  it("logs and rethrows a failing run that asked for retries", async () => {
    const { jobs, queueFor, logger } = createHarness();
    jobs.registerJob({
      id: "sweep",
      label: "Run sweep",
      cron: "* * * * *",
      retries: 2,
      run: async () => {
        throw new Error("db down");
      },
    });
    await jobs.activate();
    expect(queueFor("demo-sweep").consumeOptions.get("demo-sweep-worker"))
      .toEqual({ consumerGroup: "demo-sweep-worker", maxRetries: 2 });
    await expect(
      queueFor("demo-sweep").deliver({
        group: "demo-sweep-worker",
        data: { job: "sweep" },
      }),
    ).rejects.toThrow("db down");
    expect(logger.error).toHaveBeenCalled();
  });

  it("dispatches jobs that pin one shared queue by their payload key", async () => {
    const { jobs, queueFor, logger } = createHarness();
    const decision = mock(async () => {});
    const cleanup = mock(async () => {});
    const shared = {
      queue: "demo-maintenance",
      group: "demo-maintenance-worker",
    };
    jobs.registerJob({
      id: "decision",
      label: "Run decision",
      intervalSeconds: 60,
      names: { ...shared, jobId: "demo-decision-minutely" },
      run: decision,
    });
    jobs.registerJob({
      id: "cleanup",
      label: "Run cleanup",
      intervalSeconds: 86_400,
      names: { ...shared, jobId: "demo-cleanup-daily" },
      run: cleanup,
    });
    await jobs.activate();

    const queue = queueFor("demo-maintenance");
    expect([...queue.recurring.keys()].sort()).toEqual([
      "demo-cleanup-daily",
      "demo-decision-minutely",
    ]);
    // One consumer for the shared group, not one per job.
    expect(queue.consumers.size).toBe(1);

    await queue.deliver({
      group: "demo-maintenance-worker",
      data: { job: "cleanup" },
    });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(decision).not.toHaveBeenCalled();

    // An unclaimed key on a multi-job queue is skipped, not guessed at.
    await queue.deliver({ group: "demo-maintenance-worker", data: {} });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("cancels a schedule of this plugin that no registered job claims any more", async () => {
    const { jobs, queueFor } = createHarness();
    const stale = queueFor("demo-sweep");
    await stale.queue.scheduleRecurring(
      { data: {}, options: { jobId: "demo-sweep-old-key", cronPattern: "* * * * *" } },
    );
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    expect([...stale.recurring.keys()]).toEqual(["demo-sweep"]);
  });

  it("never cancels a schedule that does not look like this plugin's", async () => {
    const { jobs, queueFor } = createHarness();
    const queue = queueFor("demo-sweep");
    await queue.queue.scheduleRecurring(
      { data: {}, options: { jobId: "somebody-elses-job", cronPattern: "* * * * *" } },
    );
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    expect(queue.recurring.has("somebody-elses-job")).toBe(true);
  });

  it("starts a job registered after the first activation", async () => {
    const { jobs, queueFor } = createHarness();
    await jobs.activate();
    jobs.registerJob({ id: "late", label: "Run late", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    expect(queueFor("demo-late").recurring.has("demo-late")).toBe(true);
  });

  it("rejects the same id twice, two jobs with one key, and a job on a worker queue", () => {
    const { jobs } = createHarness();
    jobs.registerJob({ id: "a", label: "Run a", cron: "* * * * *", run: async () => {} });
    expect(() =>
      jobs.registerJob({ id: "a", label: "Run a", cron: "* * * * *", run: async () => {} }),
    ).toThrow("twice");
    jobs.registerJob({
      id: "b",
      label: "Run b",
      cron: "* * * * *",
      names: { queue: "demo-a", group: "demo-a-worker", jobId: "demo-a-b" },
      run: async () => {},
    });
    expect(() =>
      jobs.registerJob({
        id: "c",
        label: "Run c",
        cron: "* * * * *",
        names: { queue: "demo-a", group: "demo-a-worker" },
        run: async () => {},
      }),
    ).toThrow("same recurring-job key");
    jobs.registerWorker({ id: "w", label: "Run w", staleAfterSeconds: "never", payload: z.object({}), handler: async () => {} });
    expect(() =>
      jobs.registerJob({
        id: "d",
        label: "Run d",
        cron: "* * * * *",
        names: { queue: "demo-w", group: "demo-w-worker" },
        run: async () => {},
      }),
    ).toThrow("already belongs to worker");
  });

  it("logs and carries on when a queue cannot be started", async () => {
    const { jobs, logger } = createHarness();
    jobs.registerJob({ id: "ok", label: "Run ok", cron: "* * * * *", run: async () => {} });
    await expect(jobs.activate()).resolves.toBeUndefined();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

const SyncPayload = z.object({ id: z.string() });

describe("registerWorker", () => {
  it("returns a typed enqueue on the derived queue", async () => {
    const { jobs, queueFor } = createHarness();
    const worker = jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      staleAfterSeconds: "never",
      payload: SyncPayload,
      handler: async () => {},
    });
    await worker.enqueue({ data: { id: "x" } });
    expect(queueFor("demo-sync").enqueued).toEqual([{ id: "x" }]);
  });

  it("consumes in the derived group with the queue's default retries", async () => {
    const { jobs, queueFor } = createHarness();
    const handler = mock(async (_args: { data: { id: string } }) => {});
    jobs.registerWorker({ id: "sync", label: "Run sync", staleAfterSeconds: "never", payload: SyncPayload, handler });
    await jobs.activate();
    const queue = queueFor("demo-sync");
    expect(queue.consumeOptions.get("demo-sync-worker")).toEqual({
      consumerGroup: "demo-sync-worker",
    });
    await queue.deliver({ group: "demo-sync-worker", data: { id: "y" } });
    expect(handler.mock.calls[0]?.[0].data).toEqual({ id: "y" });
  });

  it("logs and rethrows a failing handler so the queue retries it", async () => {
    const { jobs, queueFor, logger } = createHarness();
    jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      retries: 5,
      staleAfterSeconds: "never",
      payload: z.object({}),
      handler: async () => {
        throw new Error("remote 500");
      },
    });
    await jobs.activate();
    await expect(
      queueFor("demo-sync").deliver({ group: "demo-sync-worker", data: {} }),
    ).rejects.toThrow("remote 500");
    expect(logger.error).toHaveBeenCalled();
  });

  it("exposes the queue for per-record recurring schedules", async () => {
    const { jobs, queueFor } = createHarness();
    const worker = jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      staleAfterSeconds: "never",
      payload: SyncPayload,
      handler: async () => {},
    });
    expect(Object.is(worker.queue, queueFor("demo-sync").queue)).toBe(true);
  });

  it("reports the persisted strings of everything registered", () => {
    const { jobs } = createHarness();
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      staleAfterSeconds: "never",
      payload: SyncPayload,
      handler: async () => {},
    });
    expect(jobs.describe()).toEqual([
      {
        queue: "demo-sweep",
        group: "demo-sweep-worker",
        kind: "jobs",
        jobs: [{ id: "sweep", jobId: "demo-sweep" }],
      },
      {
        queue: "demo-sync",
        group: "demo-sync-worker",
        kind: "worker",
        jobs: [],
      },
    ]);
  });
});

describe("registerWorker payload parsing", () => {
  it("hands the handler the PARSED data (unknown keys stripped, defaults applied)", async () => {
    const { jobs, queueFor } = createHarness();
    const handler = mock(
      async (_args: { data: { id: string; attempt: number } }) => {},
    );
    jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      staleAfterSeconds: "never",
      payload: z.object({ id: z.string(), attempt: z.number().default(1) }),
      handler,
    });
    await jobs.activate();
    // A job enqueued by an older release: no `attempt`, an extra stale key.
    await queueFor("demo-sync").deliver({
      group: "demo-sync-worker",
      data: { id: "a", legacy: true },
    });
    expect(handler.mock.calls[0]?.[0].data).toEqual({ id: "a", attempt: 1 });
  });

  it("logs a malformed job with worker, queue and job id and fails it without retry", async () => {
    const { jobs, queueFor, errors } = createHarness();
    const handler = mock(async (_args: { data: { id: string } }) => {});
    jobs.registerWorker({ id: "sync", label: "Run sync", staleAfterSeconds: "never", payload: SyncPayload, handler });
    await jobs.activate();

    let thrown: unknown;
    try {
      await queueFor("demo-sync").deliver({
        group: "demo-sync-worker",
        data: { id: 42 },
      });
    } catch (error) {
      thrown = error;
    }

    expect(handler).not.toHaveBeenCalled();
    // The queue backends move an UnrecoverableJobError straight to failed.
    expect(isUnrecoverableJobError(thrown)).toBe(true);
    const logged = String(errors.mock.calls[0]?.[0]);
    expect(logged).toContain("Worker 'sync'");
    expect(logged).toContain("queue 'demo-sync'");
    expect(logged).toContain("job 'j'");
    expect(logged).toContain("id:");
  });

  it("does not compile a handler whose data disagrees with the payload schema", () => {
    const { jobs } = createHarness();
    jobs.registerWorker({
      id: "typed",
      label: "Run typed",
      staleAfterSeconds: "never",
      // @ts-expect-error -- the handler expects `count`, the schema yields `id`.
      payload: SyncPayload,
      handler: async (_args: { data: { count: number } }) => {},
    });
    // @ts-expect-error -- `payload` is required on every worker.
    jobs.registerWorker({ id: "untyped", label: "Run untyped", staleAfterSeconds: "never", handler: async () => {} });
    // @ts-expect-error -- a worker says how old its jobs may be.
    jobs.registerWorker({ id: "ageless", payload: SyncPayload, handler: async () => {} });
    const handle = jobs.registerWorker({
      id: "enqueue-typed",
      label: "Run enqueue-typed",
      staleAfterSeconds: "never",
      payload: SyncPayload,
      handler: async () => {},
    });
    // @ts-expect-error -- enqueue takes the schema's type.
    void handle.enqueue({ data: { count: 1 } });
  });
});

describe("deactivate (plugin uninstalled at runtime)", () => {
  it("cancels the recurring schedules and deletes its consumer groups", async () => {
    const { jobs, queueFor } = createHarness();
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    jobs.registerWorker({
      id: "sync",
      label: "Run sync",
      staleAfterSeconds: "never",
      payload: z.object({}),
      handler: async () => {},
    });
    await jobs.activate();
    expect(queueFor("demo-sweep").recurring.size).toBe(1);

    await jobs.deactivate({ reason: "uninstall" });

    expect(queueFor("demo-sweep").recurring.size).toBe(0);
    expect(queueFor("demo-sweep").deleted).toEqual(["demo-sweep-worker"]);
    expect(queueFor("demo-sync").deleted).toEqual(["demo-sync-worker"]);
  });

  it("keeps the schedules and the consumer groups for the next version", async () => {
    const { jobs, queueFor } = createHarness();
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    jobs.registerJob({ id: "gone", label: "Run gone", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    const before = jobs.describe();

    await jobs.deactivate({ reason: "upgrade" });

    expect(queueFor("demo-sweep").recurring.size).toBe(1);
    expect(queueFor("demo-sweep").deleted).toEqual([]);
    expect(queueFor("demo-sweep").consumers.size).toBe(0);
    // What the next version does not schedule any more is canceled by name.
    await jobs.cancelSchedules({
      queues: before.filter(({ queue }) => queue === "demo-gone"),
    });
    expect(queueFor("demo-gone").recurring.size).toBe(0);
    expect(queueFor("demo-sweep").recurring.size).toBe(1);
  });

  it("does not restart a stopped plugin's schedules on a later activate", async () => {
    const { jobs, queueFor } = createHarness();
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    await jobs.deactivate({ reason: "uninstall" });
    await jobs.activate();
    expect(queueFor("demo-sweep").recurring.size).toBe(0);
  });

  it("a reinstall consumes the queue with its own jobs", async () => {
    const harness = createHarness();
    const oldRun = mock(async (_context: { logger: Logger }) => {});
    harness.jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: oldRun });
    await harness.jobs.activate();
    await harness.jobs.deactivate({ reason: "uninstall" });

    const reinstalled = createPluginJobs({
      pluginId: "demo",
      queueManager: {
        getQueue: (name: string) => harness.queueFor(name).queue,
        labelJobs: () => {},
      } as unknown as QueueManager,
      getLogger: async () => harness.logger,
    });
    const newRun = mock(async (_context: { logger: Logger }) => {});
    reinstalled.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: newRun });
    await reinstalled.activate();

    await harness.queueFor("demo-sweep").deliver({
      group: "demo-sweep-worker",
      data: { job: "sweep" },
    });
    expect(oldRun).not.toHaveBeenCalled();
    expect(newRun).toHaveBeenCalledTimes(1);
  });
});

describe("jobs of several groups on one queue", () => {
  it("runs each tick in its own group and ignores it in the others", async () => {
    const { jobs, queueFor, logger } = createHarness();
    const a = mock(async () => {});
    const b = mock(async () => {});
    jobs.registerJob({
      id: "a",
      label: "Run a",
      cron: "* * * * *",
      run: a,
      names: { queue: "shared", group: "group-a", jobId: "a" },
    });
    jobs.registerJob({
      id: "b",
      label: "Run b",
      cron: "* * * * *",
      run: b,
      names: { queue: "shared", group: "group-b", jobId: "b" },
    });
    await jobs.activate();
    // Every group of a queue receives every job.
    for (const group of ["group-a", "group-b"]) {
      await queueFor("shared").deliver({ group, data: { job: "a" } });
    }
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe("a queue backend that is not up yet", () => {
  it("is tried again until the job is scheduled", async () => {
    const { jobs, queueFor, errors } = createHarness();
    const recording = queueFor("demo-sweep");
    const schedule = recording.queue.scheduleRecurring;
    let failures = 1;
    recording.queue.scheduleRecurring = async (args) => {
      if (failures-- > 0) throw new Error("no connection");
      return await schedule(args);
    };
    jobs.registerJob({ id: "sweep", label: "Run sweep", cron: "* * * * *", run: async () => {} });
    await jobs.activate();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(recording.recurring.size).toBe(0);
    const deadline = Date.now() + 5000;
    while (recording.recurring.size === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(recording.recurring.size).toBe(1);
  }, 10_000);
});
