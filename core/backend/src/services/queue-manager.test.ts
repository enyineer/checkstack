import { describe, test, expect, mock } from "bun:test";
import { z } from "zod";
import {
  SECRET_CLEAR_SENTINEL,
  Versioned,
  field,
  secret,
  type ConnectionTestOutcome,
  type Logger,
} from "@checkstack/common";
import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueueActiveState,
  SkippedJobs,
  QueuePlugin,
  QueueStats,
  JobSummary,
  PendingJob,
  RecurringJobDetails,
  ScheduleRecurringOptions,
  ListJobsOptions,
  ListJobsResult,
} from "@checkstack/queue-api";
import { redactConfigSecrets, type ConfigService } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { SkippedJobsRecorder } from "./skipped-jobs";
import { QueueManagerImpl } from "./queue-manager";
import { QueuePluginRegistryImpl } from "./queue-plugin-registry";

const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

/** A configurable in-memory queue implementing the full Queue contract. */
class FakeQueue implements Queue<unknown> {
  testConnection = mock(
    async (): Promise<ConnectionTestOutcome> => ({ ok: true, message: "ready" }),
  );
  stop = mock(async () => {});
  private inFlight: number;
  private stats: QueueStats;
  private jobs: JobSummary[];

  constructor(opts?: {
    inFlight?: number;
    stats?: QueueStats;
    jobs?: JobSummary[];
    connectionFails?: boolean;
  }) {
    this.inFlight = opts?.inFlight ?? 0;
    this.stats = opts?.stats ?? {
      pending: 0,
      delayed: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      consumerGroups: 0,
      scope: "instance",
    };
    this.jobs = opts?.jobs ?? [];
    if (opts?.connectionFails) {
      this.testConnection = mock(async () => ({
        ok: false,
        message: "cannot reach backend",
      }));
    }
  }

  enqueued: unknown[] = [];
  consumers = 0;
  schedules = new Map<string, RecurringJobDetails>();
  /** What `movePending` hands over. */
  waiting: PendingJob[] = [];
  imported: PendingJob[] = [];
  /** Set to make every read of this queue fail (its server is gone). */
  unreachable = false;
  /** Set to make this queue take no schedule. */
  refusesSchedules = false;

  async enqueue({ data }: { data: unknown }) {
    this.enqueued.push(data);
    return "job-id";
  }
  async consume(_args?: { options: { consumerGroup: string } }) {
    this.consumers++;
    return {
      close: async () => {
        this.consumers--;
      },
    };
  }
  async scheduleRecurring({
    data,
    options,
  }: {
    data: unknown;
    options: ScheduleRecurringOptions;
  }) {
    if (this.refusesSchedules) throw new Error("no room");
    const { jobId } = options;
    this.schedules.set(
      jobId,
      options.cronPattern === undefined
        ? { jobId, data, intervalSeconds: options.intervalSeconds }
        : { jobId, data, cronPattern: options.cronPattern },
    );
    return jobId;
  }
  async cancelRecurring({ jobId }: { jobId: string }) {
    this.schedules.delete(jobId);
  }
  async listRecurringJobs() {
    if (this.unreachable) throw new Error("connection lost");
    return [...this.schedules.keys()];
  }
  async getRecurringJobDetails({ jobId }: { jobId: string }) {
    return this.schedules.get(jobId);
  }
  async movePending({
    receive,
  }: {
    receive: (job: PendingJob) => Promise<void>;
  }) {
    if (this.unreachable) throw new Error("connection lost");
    for (const job of this.waiting) await receive(job);
    const moved = this.waiting.length;
    this.waiting = [];
    return moved;
  }
  async importPending({ job }: { job: PendingJob }) {
    this.imported.push(job);
  }
  async getInFlightCount() {
    return this.inFlight;
  }
  async getStats() {
    return this.stats;
  }
  async listJobs(opts: ListJobsOptions): Promise<ListJobsResult> {
    const items = this.jobs.slice(opts.offset, opts.offset + opts.limit);
    return { items, total: this.jobs.length, hasMore: false };
  }
}

const localCapabilities: QueueCapabilities = {
  distributed: false,
  persistent: false,
  recurring: true,
  delay: true,
  priority: true,
};

/**
 * A fake backend. The one called `memory` declares `isDefault`, like the real
 * in-memory backend does; the manager never looks at the id itself.
 */
function fakePlugin(
  id: string,
  opts?: {
    queueFactory?: () => FakeQueue;
    configSchema?: z.ZodType<unknown>;
    isDefault?: boolean;
    capabilities?: QueueCapabilities;
    storageKey?: (args: { config: unknown }) => string;
  },
): QueuePlugin<unknown> & { created: FakeQueue[] } {
  const created: FakeQueue[] = [];
  return {
    id,
    label: id,
    isDefault: opts?.isDefault ?? id === "memory",
    capabilities: opts?.capabilities ?? localCapabilities,
    config: new Versioned({
      version: 1,
      schema: opts?.configSchema ?? z.object({}).passthrough(),
    }),
    created,
    ...(opts?.storageKey ? { storageKey: opts.storageKey } : {}),
    createQueue: <T,>() => {
      const q = opts?.queueFactory?.() ?? new FakeQueue();
      created.push(q);
      return q as unknown as Queue<T>;
    },
  };
}

/** Minimal in-memory ConfigService keyed by configId. */
function memoryConfigService(): ConfigService & {
  store: Map<string, unknown>;
} {
  const store = new Map<string, unknown>();
  return {
    store,
    set: async ({ id, data }) => {
      store.set(id, data);
    },
    get: async ({ id }) => store.get(id) as never,
    getMany: async ({ entries }) =>
      new Map(entries.flatMap(({ id }) => (store.has(id) ? [[id, store.get(id)] as const] : []))) as never,
    getRedacted: async <T,>({ id, config }: { id: string; config: Versioned<T> }) => {
      if (!store.has(id)) return;
      const data = z.record(z.string(), z.unknown()).parse(store.get(id));
      return redactConfigSecrets({ schema: config.schema, data }) as Partial<T>;
    },
    delete: async ({ id }) => {
      store.delete(id);
    },
    list: async () => [...store.keys()],
  };
}

/** A recorder over an in-memory store. */
function skippedJobs() {
  const entries: SkippedJobs[] = [];
  return new SkippedJobsRecorder({
    store: {
      add: async ({ skipped }) => void entries.push(skipped),
      list: async () => entries,
    },
    logger: noopLogger,
  });
}

function makeManager(plugins: QueuePlugin<unknown>[]) {
  const registry = new QueuePluginRegistryImpl();
  for (const p of plugins) registry.register({ plugin: p, owner: { pluginId: "queue-test", firstParty: true } });
  const config = memoryConfigService();
  const manager = new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
  return { manager, registry, config };
}

/** One instance: nothing to serialize against. */
const noLock = { withXactLock: async <T,>({ fn }: { fn: () => Promise<T> }) => fn() };

describe("QueuePluginRegistryImpl", () => {
  test("registers and retrieves a plugin by id", () => {
    const registry = new QueuePluginRegistryImpl();
    const p = fakePlugin("memory");
    registry.register({ plugin: p, owner: { pluginId: "queue-test", firstParty: true } });
    expect(registry.getPlugin("memory")).toBe(p);
    expect(registry.getPlugin("redis")).toBeUndefined();
    expect(registry.getPlugins()).toEqual([p]);
  });

  test("a second backend with the same id throws naming both plugins and keeps the first", () => {
    const registry = new QueuePluginRegistryImpl();
    const a = fakePlugin("memory");
    const b = fakePlugin("memory");
    registry.register({ plugin: a, owner: { pluginId: "queue-memory", firstParty: true } });
    expect(() => registry.register({ plugin: b, owner: { pluginId: "queue-evil", firstParty: true } })).toThrow(
      /queue-memory.*queue-evil|queue-evil.*queue-memory/,
    );
    expect(registry.getPlugin("memory")).toBe(a);
    expect(registry.getPlugins()).toHaveLength(1);
  });

  test("an uninstalled plugin's backend is removed", () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory", firstParty: true } });
    registry.register({ plugin: fakePlugin("bullmq"), owner: { pluginId: "queue-bullmq", firstParty: true } });
    unregisterAllRegistriesByOwner({ pluginId: "queue-bullmq" });
    expect(registry.getPlugin("bullmq")).toBeUndefined();
    expect(registry.getPlugins().map((p) => p.id)).toEqual(["memory"]);
  });
});

describe("QueueManagerImpl — defaults", () => {
  test("defaults to the backend that declares isDefault, whatever its id", async () => {
    const { manager } = makeManager([
      fakePlugin("in-process", { isDefault: true }),
      fakePlugin("bullmq", { capabilities: { ...localCapabilities, distributed: true } }),
    ]);
    await manager.loadConfiguration();
    expect(manager.getActivePlugin()).toBe("in-process");
    expect(manager.getActiveState()).toEqual({ status: "active", pluginId: "in-process" });
  });

  test("starts the default backend with its schema defaults", async () => {
    const withDefaults = fakePlugin("memory", {
      configSchema: z.object({
        concurrency: z.number().min(1).max(100).default(10).describe("Concurrency"),
        maxQueueSize: z.number().min(1).max(1_000_000).default(10_000).describe("Size"),
      }),
    });
    const { manager } = makeManager([withDefaults]);
    await manager.loadConfiguration();
    expect(manager.getActiveConfig()).toEqual({ concurrency: 10, maxQueueSize: 10_000 });
  });

  test("a second isDefault backend throws naming both plugins", () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({
      plugin: fakePlugin("a", { isDefault: true }),
      owner: { pluginId: "queue-a", firstParty: true },
    });
    expect(() =>
      registry.register({
        plugin: fakePlugin("b", { isDefault: true }),
        owner: { pluginId: "queue-b", firstParty: true },
      }),
    ).toThrow(/queue-b.*queue-a|queue-a.*queue-b/);
  });

  test("a stored active id naming a non-default backend keeps resolving after a restart", async () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory", firstParty: true } });
    registry.register({ plugin: fakePlugin("bullmq"), owner: { pluginId: "queue-bullmq", firstParty: true } });
    const config = memoryConfigService();
    const first = new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
    await first.loadConfiguration();
    await first.setActiveBackend({ pluginId: "bullmq", config: {} });

    const restarted = new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
    await restarted.loadConfiguration();
    expect(restarted.getActivePlugin()).toBe("bullmq");
  });
});

describe("QueueManagerImpl — getQueue proxy stability", () => {
  test("returns the same stable proxy for the same queue name", () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    const a = manager.getQueue("emails");
    const b = manager.getQueue("emails");
    expect(a).toBe(b);
  });

  test("a queue gets its backend at once when the configuration is loaded", async () => {
    const plugin = fakePlugin("memory");
    const { manager } = makeManager([plugin]);
    await manager.loadConfiguration();
    manager.getQueue("emails");
    expect(plugin.created).toHaveLength(1);
  });

  test("a queue created before that waits, and says so when used", async () => {
    const plugin = fakePlugin("memory");
    const { manager } = makeManager([plugin]);
    const queue = manager.getQueue("emails");
    expect(plugin.created).toHaveLength(0);
    await expect(queue.enqueue({ data: 1 })).rejects.toThrow(/has no backend/);
    await queue.consume({ consumer: async () => {}, options: { consumerGroup: "g" } });
    await manager.loadConfiguration();
    expect(plugin.created[0]!.consumers).toBe(1);
  });
});

describe("QueueManagerImpl — booting on a stored backend", () => {
  /** A restart: the choice is stored, plugins register while they load. */
  async function restart() {
    const config = memoryConfigService();
    const before = makeManager([fakePlugin("memory"), fakePlugin("bullmq")]);
    const first = new QueueManagerImpl(before.registry, config, noopLogger, skippedJobs(), noLock);
    await first.loadConfiguration();
    await first.setActiveBackend({ pluginId: "bullmq", config: { host: "redis" } });

    const registry = new QueuePluginRegistryImpl();
    const manager = new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
    // What the host does before it loads any plugin.
    await manager.loadConfiguration();
    return { manager, registry };
  }

  test("queues created while plugins load run on the stored backend, never on the default", async () => {
    const { manager, registry } = await restart();
    const memory = fakePlugin("memory");
    const bullmq = fakePlugin("bullmq");
    registry.register({ plugin: memory, owner: { pluginId: "queue-memory", firstParty: true } });
    const early = manager.getQueue("early");
    registry.register({ plugin: bullmq, owner: { pluginId: "queue-bullmq", firstParty: true } });
    // A plugin that uses its queue in `init`, while the config still loads.
    const late = manager.getQueue("late");
    await late.enqueue({ data: "job" });
    await early.enqueue({ data: "job" });

    expect(memory.created).toHaveLength(0);
    expect(bullmq.created).toHaveLength(2);
    expect(manager.getActiveConfig()).toEqual({ host: "redis" });
  });

  test("a backend that is not installed makes its queues fail loudly", async () => {
    const { manager, registry } = await restart();
    const memory = fakePlugin("memory");
    registry.register({ plugin: memory, owner: { pluginId: "queue-memory", firstParty: true } });
    await expect(manager.getQueue("q").enqueue({ data: 1 })).rejects.toThrow();
    expect(memory.created).toHaveLength(0);
    expect(manager.getActiveState().status).toBe("unavailable");
  });

  test("refuses to boot when the choice cannot be read", async () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory", firstParty: true } });
    const manager = new QueueManagerImpl(
      registry,
      {
        ...memoryConfigService(),
        get: async () => {
          throw new Error("database is down");
        },
      },
      noopLogger,
      skippedJobs(), noLock);
    await expect(manager.loadConfiguration()).rejects.toThrow(/database is down/);
  });
});

describe("QueueManagerImpl — handing over to another backend", () => {
  const waitingJob: PendingJob = {
    id: "report-1",
    deduplicate: true,
    data: { report: 1 },
    priority: 5,
    dueAt: new Date(0),
    timestamp: new Date(0),
    attempts: 1,
    consumerGroup: "exports",
  };

  async function onMemory(target = fakePlugin("bullmq")) {
    const memory = fakePlugin("memory");
    const { manager, config } = makeManager([memory, target]);
    await manager.loadConfiguration();
    const queue = manager.getQueue("exports");
    await queue.consume({
      consumer: async () => {},
      options: { consumerGroup: "exports" },
    });
    await queue.scheduleRecurring({
      data: { a: 1 },
      options: { jobId: "hourly", intervalSeconds: 3600 },
    });
    await queue.scheduleRecurring({
      data: { a: 2 },
      options: { jobId: "nightly", cronPattern: "0 3 * * *" },
    });
    memory.created[0]!.waiting = [waitingJob];
    return { manager, config, memory, old: memory.created[0]!, target, queue };
  }

  const refusing = () =>
    fakePlugin("bullmq", {
      queueFactory: () => Object.assign(new FakeQueue(), { refusesSchedules: true }),
    });

  test("schedules, waiting jobs and consumers move", async () => {
    const { manager, old, target } = await onMemory();
    const result = await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    expect(result).toEqual({
      success: true,
      migratedRecurringJobs: 2,
      movedJobs: 1,
      warnings: [],
    });
    const next = target.created.at(-1)!;
    expect(next.consumers).toBe(1);
    expect([...next.schedules.values()]).toEqual([
      expect.objectContaining({ jobId: "hourly", data: { a: 1 }, intervalSeconds: 3600 }),
      expect.objectContaining({ jobId: "nightly", data: { a: 2 }, cronPattern: "0 3 * * *" }),
    ]);
    expect(next.imported).toEqual([waitingJob]);
    // Switching back must not find them a second time.
    expect(old.schedules.size).toBe(0);
    expect(old.stop).toHaveBeenCalled();
  });

  test("an old backend that is gone does not block the switch", async () => {
    const { manager, old, target } = await onMemory();
    old.unreachable = true;
    const result = await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    expect(result.success).toBe(true);
    // The schedules this process made are known without asking.
    expect([...target.created.at(-1)!.schedules.keys()]).toEqual(["hourly", "nightly"]);
    expect(result.warnings.join()).toContain('Not every waiting job of "Exports" could be moved');
  });

  test("a schedule that cannot move is named in the words of the job list, never by its id", async () => {
    const { manager, old } = await onMemory(refusing());
    manager.labelJobs([
      { queue: "exports", scheduleId: "hourly", label: "Send the hourly export" },
      { queue: "exports", scheduleId: "nightly", label: "Send the nightly export" },
    ]);
    const { warnings } = await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    expect(warnings).toEqual([
      'The schedule of "Send the hourly export" could not be moved: no room',
      'The schedule of "Send the nightly export" could not be moved: no room',
    ]);
    // Switching back finds them: a schedule leaves the old queue only once it moved.
    expect([...old.schedules.keys()]).toEqual(["hourly", "nightly"]);
  });

  test("schedules that share one name are reported once", async () => {
    const { manager } = await onMemory(refusing());
    manager.labelJobs([{ queue: "exports", label: "Send exports" }]);
    const { warnings } = await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    expect(warnings).toEqual(['The schedule of "Send exports" could not be moved: no room']);
  });

  test("a new configuration of the same storage leaves everything in place", async () => {
    const shared = fakePlugin("bullmq", {
      storageKey: ({ config }) => String((config as { host: string }).host),
    });
    const { manager } = await onMemory(shared);
    await manager.setActiveBackend({ pluginId: "bullmq", config: { host: "a" } });
    const first = shared.created.at(-1)!;
    first.waiting = [waitingJob];
    const same = await manager.setActiveBackend({
      pluginId: "bullmq",
      config: { host: "a", concurrency: 20 },
    });
    expect([same.movedJobs, same.migratedRecurringJobs]).toEqual([0, 0]);
    expect(first.schedules.size).toBe(2);
    expect(first.waiting).toHaveLength(1);
    expect(first.stop).toHaveBeenCalled();

    const current = shared.created.at(-1)!;
    current.waiting = [waitingJob];
    current.schedules = first.schedules;
    const other = await manager.setActiveBackend({
      pluginId: "bullmq",
      config: { host: "b" },
    });
    expect([other.movedJobs, other.migratedRecurringJobs]).toEqual([1, 2]);
  });

  test("other pods switch when they see the new version, and move their own jobs", async () => {
    const { manager, config } = await onMemory();
    const memoryB = fakePlugin("memory");
    const bullmqB = fakePlugin("bullmq");
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: memoryB, owner: { pluginId: "queue-memory", firstParty: true } });
    registry.register({ plugin: bullmqB, owner: { pluginId: "queue-bullmq", firstParty: true } });
    const podB = new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
    await podB.loadConfiguration();
    podB.getQueue("exports");
    memoryB.created[0]!.waiting = [waitingJob];
    podB.startPolling(5);
    await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    const deadline = Date.now() + 2000;
    while ((bullmqB.created[0]?.imported.length ?? 0) === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await podB.shutdown();
    expect(podB.getActivePlugin()).toBe("bullmq");
    expect(bullmqB.created[0]!.imported).toEqual([waitingJob]);
  });

  test("a choice that cannot be saved changes nothing", async () => {
    const { manager, config, target, queue } = await onMemory();
    config.set = async () => {
      throw new Error("database is down");
    };
    const created = target.created.length;
    await expect(
      manager.setActiveBackend({ pluginId: "bullmq", config: {} }),
    ).rejects.toThrow(/database is down/);
    // Only the connection test touched the new backend.
    expect(target.created.length).toBe(created + 1);
    await queue.enqueue({ data: "still works" });
  });
});

describe("QueueManagerImpl — setActiveBackend (provider selection + lifecycle)", () => {
  test("throws when the target plugin is not registered", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    await expect(manager.setActiveBackend({ pluginId: "redis", config: {} })).rejects.toThrow(
      /is not installed/,
    );
  });

  test("rejects a config that fails the plugin's schema", async () => {
    const strict = fakePlugin("redis", {
      configSchema: z.object({ host: z.string().max(200).describe("Host") }),
    });
    const { manager } = makeManager([fakePlugin("memory"), strict]);
    await expect(
      manager.setActiveBackend({ pluginId: "redis", config: { host: 123 } }),
    ).rejects.toThrow();
  });

  test("throws (and does not switch) when the connection test fails", async () => {
    const failing = fakePlugin("redis", {
      queueFactory: () => new FakeQueue({ connectionFails: true }),
    });
    const { manager } = makeManager([fakePlugin("memory"), failing]);
    await expect(
      manager.setActiveBackend({ pluginId: "redis", config: {} }),
    ).rejects.toThrow(/Failed to connect/i);
    // Stays on the previous backend.
    expect(manager.getActivePlugin()).toBe("memory");
  });

  test("switches provider, persists config + active pointer on success", async () => {
    const redis = fakePlugin("redis");
    const { manager, config } = makeManager([fakePlugin("memory"), redis]);

    const result = await manager.setActiveBackend({ pluginId: "redis", config: { url: "x" } });

    expect(result.success).toBe(true);
    expect(manager.getActivePlugin()).toBe("redis");
    expect(manager.getActiveConfig()).toEqual({ url: "x" });
    // Persisted: the plugin config and the active-pointer.
    expect(config.store.get("redis")).toEqual({ url: "x" });
    expect(config.store.get("queue:active")).toMatchObject({
      activePluginId: "redis",
    });
  });

  test("connects with the stored password when the form left it blank", async () => {
    const used: unknown[] = [];
    const redis = fakePlugin("redis", {
      configSchema: z.object({
        host: field.text({ destination: true }).max(200).describe("Host"),
        size: z.number().min(1).max(9).default(1).describe("Size"),
        password: secret().max(200).optional().describe("Password"),
      }),
      queueFactory: () => new FakeQueue({}),
    });
    const createQueue = redis.createQueue.bind(redis);
    redis.createQueue = (args) => {
      used.push(args.config);
      return createQueue(args);
    };
    const { manager, config } = makeManager([fakePlugin("memory"), redis]);
    await manager.setActiveBackend({
      pluginId: "redis",
      config: { host: "a", password: "stored-pw" },
    });
    used.length = 0;

    await manager.testBackend({ pluginId: "redis", config: { host: "a", size: 2 } });
    await manager.setActiveBackend({
      pluginId: "redis",
      config: { host: "a", size: 2, password: "" },
    });
    expect(used.length).toBeGreaterThan(1);
    const complete = { host: "a", size: 2, password: "stored-pw" };
    for (const value of used) expect(value).toEqual(complete);
    expect(manager.getActiveConfig()).toEqual(complete);

    // Another server does not get the stored password, by a test or by a save.
    used.length = 0;
    for (const config of [{ host: "b" }, { host: "b", password: "" }]) {
      for (const send of [
        () => manager.testBackend({ pluginId: "redis", config }),
        () => manager.setActiveBackend({ pluginId: "redis", config }),
      ]) {
        const error = await send().then(
          () => undefined,
          (error_: unknown) => error_,
        );
        expect(error).toMatchObject({
          code: "BAD_REQUEST",
          data: { code: "CONFIG_VALIDATION", issues: [{ path: ["password"] }] },
        });
      }
    }
    expect(used).toEqual([]);
    // Typed again it may go there, also when it is the same one.
    await manager.testBackend({
      pluginId: "redis",
      config: { host: "b", password: "stored-pw" },
    });
    expect(used.at(-1)).toMatchObject({ host: "b", password: "stored-pw" });

    await manager.setActiveBackend({
      pluginId: "redis",
      config: { host: "b", password: SECRET_CLEAR_SENTINEL },
    });
    expect(used.at(-1)).toEqual({ host: "b", size: 1 });
    expect(config.store.get("redis")).toEqual({ host: "b", size: 1 });
  });
});

describe("QueueManagerImpl - a saved config above a tightened limit", () => {
  const redisWith = ({ maxHost }: { maxHost: number }) =>
    fakePlugin("redis", {
      configSchema: z.object({
        host: z.string().max(maxHost).describe("Host"),
        password: secret().max(200).optional().describe("Password"),
        concurrency: z.number().min(1).max(100).default(10).describe("Concurrency"),
      }),
      queueFactory: () => new FakeQueue({}),
    });

  test("the form shows it, an unrelated edit saves, a longer value does not", async () => {
    const host = "redis.internal.example";
    const { manager, config } = makeManager([fakePlugin("memory"), redisWith({ maxHost: 5 })]);
    config.store.set("redis", { host, password: "stored-pw", concurrency: 10 });

    const shown = await manager.getConfigView({ pluginId: "redis" });
    expect(shown.config).toEqual({ host, concurrency: 10 });
    expect(shown.storedSecretFields).toEqual(["password"]);

    await manager.setActiveBackend({ pluginId: "redis", config: { host, password: "", concurrency: 20 } });
    expect(config.store.get("redis")).toEqual({ host, password: "stored-pw", concurrency: 20 });
    await expect(
      manager.setActiveBackend({ pluginId: "redis", config: { host: `${host}.other`, concurrency: 20 } }),
    ).rejects.toThrow();
  });
});

describe("QueueManagerImpl — getAggregatedStats (scope narrowing)", () => {
  test("sums counts across queues and narrows scope to instance if any queue is instance-scoped", async () => {
    const clusterStats: QueueStats = {
      pending: 1,
      delayed: 4,
      processing: 2,
      completed: 3,
      failed: 4,
      consumerGroups: 1,
      scope: "cluster",
    };
    const instanceStats: QueueStats = {
      pending: 10,
      delayed: 1,
      processing: 0,
      completed: 0,
      failed: 0,
      consumerGroups: 1,
      scope: "instance",
    };
    let call = 0;
    const memory = fakePlugin("memory", {
      queueFactory: () =>
        new FakeQueue({ stats: call++ === 0 ? clusterStats : instanceStats }),
    });
    const { manager } = makeManager([memory]);
    await manager.loadConfiguration();
    manager.getQueue("a");
    manager.getQueue("b");

    const agg = await manager.getAggregatedStats();
    expect(agg.pending).toBe(11);
    expect(agg.delayed).toBe(5);
    expect(agg.completed).toBe(3);
    // one instance-scoped queue forces the aggregate to "instance".
    expect(agg.scope).toBe("instance");
  });

  test("reports instance scope when no queues exist", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    const agg = await manager.getAggregatedStats();
    expect(agg.scope).toBe("instance");
    expect(agg.pending).toBe(0);
  });
});

describe("QueueManagerImpl — listJobs aggregation", () => {
  test("returns empty for a zero limit without touching queues", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    manager.getQueue("a");
    const res = await manager.listJobs({ state: "waiting", offset: 0, limit: 0 });
    expect(res).toEqual({ items: [], total: 0, hasMore: false });
  });

  test("merge-sorts completed jobs across queues by finishedAt descending", async () => {
    const older: JobSummary = {
      id: "old",
      state: "completed",
      enqueuedAt: new Date("2026-06-01T00:00:00Z"),
      finishedAt: new Date("2026-06-01T01:00:00Z"),
      attempts: 1,
    };
    const newer: JobSummary = {
      id: "new",
      state: "completed",
      enqueuedAt: new Date("2026-06-02T00:00:00Z"),
      finishedAt: new Date("2026-06-02T01:00:00Z"),
      attempts: 1,
    };
    let call = 0;
    const memory = fakePlugin("memory", {
      queueFactory: () =>
        new FakeQueue({ jobs: call++ === 0 ? [older] : [newer] }),
    });
    const { manager } = makeManager([memory]);
    await manager.loadConfiguration();
    manager.getQueue("a");
    manager.getQueue("b");

    const res = await manager.listJobs({
      state: "completed",
      offset: 0,
      limit: 10,
    });
    expect(res.items.map((j) => j.id)).toEqual(["new", "old"]);
    expect(res.total).toBe(2);
  });

  test("every job gets its readable name, also one queued before names existed", async () => {
    const at = new Date("2026-06-01T00:00:00Z");
    const run: JobSummary = {
      id: "repeat:storage-gc:1780272000000",
      name: "storage-gc",
      scheduleId: "storage-gc",
      consumerGroup: "storage-gc-worker",
      state: "completed",
      enqueuedAt: at,
      finishedAt: at,
      attempts: 1,
    };
    const left: JobSummary = { ...run, id: "1", name: "gone-old-sweep", scheduleId: undefined };
    const { manager } = makeManager([
      fakePlugin("memory", { queueFactory: () => new FakeQueue({ jobs: [run, left] }) }),
    ]);
    await manager.loadConfiguration();
    manager.getQueue("a");
    manager.labelJobs([
      { queue: "storage-gc", consumerGroup: "storage-gc-worker", scheduleId: "storage-gc", label: "Delete unused files" },
    ]);
    const { items } = await manager.listJobs({ state: "completed", offset: 0, limit: 10 });
    expect(items.map((job) => job.label)).toEqual(["Delete unused files", "Gone old sweep"]);
  });
});

describe("QueueManagerImpl — shutdown", () => {
  test("stops every queue proxy", async () => {
    const queues: FakeQueue[] = [];
    const memory = fakePlugin("memory", {
      queueFactory: () => {
        const q = new FakeQueue();
        queues.push(q);
        return q;
      },
    });
    const { manager } = makeManager([memory]);
    await manager.loadConfiguration();
    manager.getQueue("a");
    manager.getQueue("b");

    await manager.shutdown();

    expect(queues).toHaveLength(2);
    for (const q of queues) {
      expect(q.stop).toHaveBeenCalled();
    }
  });
});

function capturingLogger(): {
  logger: Logger;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warn: (message: string) => {
      warnings.push(message);
    },
    error: (message: string) => {
      errors.push(message);
    },
  } as unknown as Logger;
  return { logger, errors, warnings };
}

describe("QueueManagerImpl — watching the schedules", () => {
  test("says once that they cannot be checked, and again after it worked", async () => {
    let refuses = true;
    let checks = 0;
    const registry = new QueuePluginRegistryImpl();
    registry.register({
      plugin: fakePlugin("memory", {
        queueFactory: () =>
          Object.assign(new FakeQueue(), {
            storageId: async () => {
              checks++;
              if (refuses) throw new Error("unknown command");
              return "store-1";
            },
          }),
      }),
      owner: { pluginId: "queue-memory", firstParty: true },
    });
    const { logger, warnings } = capturingLogger();
    const manager = new QueueManagerImpl(registry, memoryConfigService(), logger, skippedJobs(), noLock);
    await manager.loadConfiguration();
    manager.getQueue("emails");
    const afterChecks = async (count: number) => {
      const until = checks + count;
      while (checks < until) await new Promise((resolve) => setTimeout(resolve, 1));
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    manager.startScheduleWatch(1);
    try {
      await afterChecks(5);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("Could not check the schedules of queue 'emails'");
      refuses = false;
      await afterChecks(2);
      refuses = true;
      await afterChecks(5);
      expect(warnings).toHaveLength(2);
    } finally {
      await manager.shutdown();
    }
  });
});

describe("QueueManagerImpl — uninstalling the active backend's plugin", () => {
  function setup() {
    const created: FakeQueue[] = [];
    const bullmq = fakePlugin("bullmq", {
      capabilities: { ...localCapabilities, distributed: true },
      queueFactory: () => {
        const queue = new FakeQueue();
        created.push(queue);
        return queue;
      },
    });
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory", firstParty: true } });
    registry.register({ plugin: bullmq, owner: { pluginId: "queue-bullmq", firstParty: true } });
    const { logger, errors } = capturingLogger();
    const manager = new QueueManagerImpl(registry, memoryConfigService(), logger, skippedJobs(), noLock);
    return { manager, registry, bullmq, created, errors };
  }

  test("drops and stops the queues, fails enqueue loudly and reports the state", async () => {
    const { manager, created, errors } = setup();
    await manager.loadConfiguration();
    const proxy = manager.getQueue<string>("emails");
    await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    const live = created.at(-1)!;
    await proxy.enqueue({ data: "before" });
    expect(live.enqueued).toEqual(["before"]);

    unregisterAllRegistriesByOwner({ pluginId: "queue-bullmq" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(live.stop).toHaveBeenCalled();
    await expect(proxy.enqueue({ data: "after" })).rejects.toThrow(
      /unavailable.*was removed with its plugin/,
    );
    expect(live.enqueued).toEqual(["before"]);
    const state: QueueActiveState = manager.getActiveState();
    expect(state.status).toBe("unavailable");
    expect(errors.join("\n")).toContain("queue-bullmq");
    // No silent fallback to another backend.
    expect(manager.getActivePlugin()).toBe("bullmq");
    // The dead queues no longer count in the stats.
    expect((await manager.getAggregatedStats()).pending).toBe(0);
  });

  test("rebuilds the queues and re-applies consumers when the plugin comes back", async () => {
    const { manager, registry, bullmq, created } = setup();
    await manager.loadConfiguration();
    const proxy = manager.getQueue<string>("emails");
    await manager.setActiveBackend({ pluginId: "bullmq", config: {} });
    await proxy.consume({ consumer: async () => {}, options: { consumerGroup: "g" } });

    unregisterAllRegistriesByOwner({ pluginId: "queue-bullmq" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    registry.register({ plugin: bullmq, owner: { pluginId: "queue-bullmq", firstParty: true } });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(manager.getActiveState()).toEqual({ status: "active", pluginId: "bullmq" });
    const restored = created.at(-1)!;
    expect(restored.consumers).toBe(1);
    await proxy.enqueue({ data: "again" });
    expect(restored.enqueued).toEqual(["again"]);
  });

  test("uninstalling a backend that is not active changes nothing", async () => {
    const { manager } = setup();
    await manager.loadConfiguration();
    manager.getQueue("emails");
    unregisterAllRegistriesByOwner({ pluginId: "queue-bullmq" });
    expect(manager.getActiveState()).toEqual({ status: "active", pluginId: "memory" });
  });
});

describe("QueueManagerImpl — options outside the contract", () => {
  test("are refused before they reach a backend, so every backend can rely on them", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    await manager.loadConfiguration();
    const queue = manager.getQueue<string>("q");
    await expect(
      queue.enqueue({ data: "x", options: { priority: -1 } }),
    ).rejects.toThrow(/Invalid enqueue options/);
    await expect(
      queue.consume({ consumer: async () => {}, options: { consumerGroup: "" } }),
    ).rejects.toThrow(/Invalid consume options/);
    await expect(
      queue.scheduleRecurring({
        data: "x",
        options: { jobId: "j", intervalSeconds: 0 },
      }),
    ).rejects.toThrow(/Invalid scheduleRecurring options/);
  });
});

describe("QueueManagerImpl — testBackend", () => {
  test("reports the backend's own outcome and stops the probe queue", async () => {
    const probe = new FakeQueue();
    const { manager } = makeManager([
      fakePlugin("memory", { queueFactory: () => probe }),
    ]);
    const result = await manager.testBackend({ pluginId: "memory", config: {} });
    expect(result).toMatchObject({ ok: true, message: "ready" });
    expect(probe.stop).toHaveBeenCalled();
  });

  test("a failed outcome is a result, a throwing backend too", async () => {
    const { manager } = makeManager([
      fakePlugin("memory"),
      fakePlugin("down", { queueFactory: () => new FakeQueue({ connectionFails: true }) }),
      fakePlugin("boom", {
        queueFactory: () => {
          throw new Error("no route to host");
        },
      }),
    ]);
    expect(await manager.testBackend({ pluginId: "down", config: {} })).toMatchObject({
      ok: false,
      message: "cannot reach backend",
    });
    const boom = await manager.testBackend({ pluginId: "boom", config: {} });
    expect(boom.ok).toBe(false);
    expect(boom.message).toContain("no route to host");
  });

  test("an unknown backend is an error, not a result", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    await expect(manager.testBackend({ pluginId: "nope", config: {} })).rejects.toThrow(
      /is not installed/,
    );
  });
});

describe("QueueManagerImpl - a start that fails", () => {
  function flakyConfig({ failures }: { failures: number }) {
    const config = memoryConfigService();
    let left = failures;
    const read = config.get.bind(config);
    return {
      ...config,
      get: (async (args) => {
        if (args.id === "memory" && left-- > 0) throw new Error("database restart");
        return read(args);
      }) satisfies ConfigService["get"],
    };
  }

  test("a config read that fails at boot is tried again by the poll", async () => {
    const registry = new QueuePluginRegistryImpl();
    const memory = fakePlugin("memory");
    registry.register({ plugin: memory, owner: { pluginId: "queue-memory", firstParty: true } });
    const manager = new QueueManagerImpl(registry, flakyConfig({ failures: 1 }), noopLogger, skippedJobs(), noLock);
    const queue = manager.getQueue("q");
    await manager.loadConfiguration();
    expect(manager.getStartFailure()).toContain("database restart");
    expect(manager.getActiveState().status).toBe("unavailable");

    await manager.pollOnce();

    expect(manager.getStartFailure()).toBeUndefined();
    expect(manager.getActiveState().status).toBe("active");
    await queue.enqueue({ data: 1 });
  });

  test("one queue that cannot start leaves the others running and is retried", async () => {
    let refused = 1;
    const memory = fakePlugin("memory", {
      queueFactory: () => {
        const queue = new FakeQueue();
        const consume = queue.consume.bind(queue);
        queue.consume = async (args) => {
          if (args?.options.consumerGroup === "a" && refused-- > 0) throw new Error("no room");
          return consume(args);
        };
        return queue;
      },
    });
    const registry = new QueuePluginRegistryImpl();
    const manager = new QueueManagerImpl(registry, memoryConfigService(), noopLogger, skippedJobs(), noLock);
    for (const group of ["a", "b"]) {
      await manager.getQueue(group).consume({ consumer: async () => {}, options: { consumerGroup: group } });
    }
    await manager.loadConfiguration();
    registry.register({ plugin: memory, owner: { pluginId: "queue-memory", firstParty: true } });
    await manager.getQueue("b").enqueue({ data: 1 });
    expect(manager.getStartFailure()).toContain("no room");
    expect(memory.created).toHaveLength(2);
    expect(memory.created[1]!.consumers).toBe(1);

    await manager.pollOnce();

    expect(manager.getStartFailure()).toBeUndefined();
    expect(memory.created).toHaveLength(2);
    expect(memory.created[0]!.consumers).toBe(1);
  });
});

describe("QueueManagerImpl - a queue that cannot be created during a switch", () => {
  test("stays failed until it runs on the new backend", async () => {
    let refusals = 0;
    const next = fakePlugin("next", {
      queueFactory: () => {
        // Let the connection test through; refuse queue creation after it.
        if (next.created.length > 0 && refusals-- > 0) throw new Error("no room");
        return new FakeQueue();
      },
    });
    const registry = new QueuePluginRegistryImpl();
    for (const plugin of [fakePlugin("memory"), next]) {
      registry.register({ plugin, owner: { pluginId: `queue-${plugin.id}`, firstParty: true } });
    }
    const manager = new QueueManagerImpl(registry, memoryConfigService(), noopLogger, skippedJobs(), noLock);
    await manager.getQueue("a").consume({ consumer: async () => {}, options: { consumerGroup: "g" } });
    await manager.loadConfiguration();

    refusals = 2;
    await manager.setActiveBackend({ pluginId: "next", config: {} });
    expect(manager.getStartFailure()).toContain("no room");

    await manager.pollOnce();
    expect(manager.getStartFailure()).toContain("no room");

    await manager.pollOnce();
    expect(manager.getStartFailure()).toBeUndefined();
    expect(next.created.at(-1)!.consumers).toBe(1);
  });
});

describe("QueueManagerImpl - switches made on two instances", () => {
  test("each switch gets its own version and both instances end on the last one", async () => {
    const config = memoryConfigService();
    const pods = [0, 1].map(() => {
      const registry = new QueuePluginRegistryImpl();
      for (const id of ["memory", "one", "two"]) {
        registry.register({ plugin: fakePlugin(id), owner: { pluginId: `queue-${id}`, firstParty: true } });
      }
      return new QueueManagerImpl(registry, config, noopLogger, skippedJobs(), noLock);
    });
    for (const pod of pods) await pod.loadConfiguration();
    await pods[0]!.setActiveBackend({ pluginId: "one", config: {} });
    await pods[1]!.setActiveBackend({ pluginId: "two", config: {} });
    for (const pod of pods) await pod.pollOnce();
    expect(pods.map((pod) => pod.getActivePlugin())).toEqual(["two", "two"]);
  });
});
