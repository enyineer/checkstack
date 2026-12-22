import { describe, test, expect, mock } from "bun:test";
import { z } from "zod";
import {
  SECRET_CLEAR_SENTINEL,
  Versioned,
  secret,
  type ConnectionTestOutcome,
} from "@checkstack/common";
import type {
  Queue,
  QueueCapabilities,
  QueueActiveState,
  QueuePlugin,
  QueueStats,
  JobSummary,
  ListJobsOptions,
  ListJobsResult,
} from "@checkstack/queue-api";
import {
  unregisterAllRegistriesByOwner,
  type ConfigService,
  type Logger,
} from "@checkstack/backend-api";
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

  async enqueue({ data }: { data: unknown }) {
    this.enqueued.push(data);
    return "job-id";
  }
  async consume() {
    this.consumers++;
  }
  async scheduleRecurring() {
    return "job-id";
  }
  async cancelRecurring() {}
  async listRecurringJobs() {
    return [];
  }
  async getRecurringJobDetails() {
    return undefined;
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
    createQueue: () => {
      const q = opts?.queueFactory?.() ?? new FakeQueue();
      created.push(q);
      return q;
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
    getRedacted: async () => undefined,
    delete: async ({ id }) => {
      store.delete(id);
    },
    list: async () => [...store.keys()],
  };
}

function makeManager(plugins: QueuePlugin<unknown>[]) {
  const registry = new QueuePluginRegistryImpl();
  for (const p of plugins) registry.register({ plugin: p, owner: { pluginId: "queue-test" } });
  const config = memoryConfigService();
  const manager = new QueueManagerImpl(registry, config, noopLogger);
  return { manager, registry, config };
}

describe("QueuePluginRegistryImpl", () => {
  test("registers and retrieves a plugin by id", () => {
    const registry = new QueuePluginRegistryImpl();
    const p = fakePlugin("memory");
    registry.register({ plugin: p, owner: { pluginId: "queue-test" } });
    expect(registry.getPlugin("memory")).toBe(p);
    expect(registry.getPlugin("redis")).toBeUndefined();
    expect(registry.getPlugins()).toEqual([p]);
  });

  test("a second backend with the same id throws naming both plugins and keeps the first", () => {
    const registry = new QueuePluginRegistryImpl();
    const a = fakePlugin("memory");
    const b = fakePlugin("memory");
    registry.register({ plugin: a, owner: { pluginId: "queue-memory" } });
    expect(() => registry.register({ plugin: b, owner: { pluginId: "queue-evil" } })).toThrow(
      /queue-memory.*queue-evil|queue-evil.*queue-memory/,
    );
    expect(registry.getPlugin("memory")).toBe(a);
    expect(registry.getPlugins()).toHaveLength(1);
  });

  test("an uninstalled plugin's backend is removed", () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory" } });
    registry.register({ plugin: fakePlugin("bullmq"), owner: { pluginId: "queue-bullmq" } });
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
      owner: { pluginId: "queue-a" },
    });
    expect(() =>
      registry.register({
        plugin: fakePlugin("b", { isDefault: true }),
        owner: { pluginId: "queue-b" },
      }),
    ).toThrow(/queue-b.*queue-a|queue-a.*queue-b/);
  });

  test("a stored active id naming a non-default backend keeps resolving after a restart", async () => {
    const registry = new QueuePluginRegistryImpl();
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory" } });
    registry.register({ plugin: fakePlugin("bullmq"), owner: { pluginId: "queue-bullmq" } });
    const config = memoryConfigService();
    const first = new QueueManagerImpl(registry, config, noopLogger);
    await first.loadConfiguration();
    await first.setActiveBackend({ pluginId: "bullmq", config: {} });

    const restarted = new QueueManagerImpl(registry, config, noopLogger);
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

  test("eagerly initializes the proxy from the declared default plugin", () => {
    const plugin = fakePlugin("memory");
    const { manager } = makeManager([plugin]);
    manager.getQueue("emails");
    // The memory default creates the underlying queue immediately.
    expect(plugin.created).toHaveLength(1);
  });
});

describe("QueueManagerImpl — setActiveBackend (provider selection + lifecycle)", () => {
  test("throws when the target plugin is not registered", async () => {
    const { manager } = makeManager([fakePlugin("memory")]);
    await expect(manager.setActiveBackend({ pluginId: "redis", config: {} })).rejects.toThrow(
      /not found/i,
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
        host: z.string().max(200).describe("Host"),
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

    await manager.testBackend({ pluginId: "redis", config: { host: "b" } });
    await manager.setActiveBackend({ pluginId: "redis", config: { host: "b", password: "" } });
    for (const value of used) expect(value).toEqual({ host: "b", password: "stored-pw" });
    expect(manager.getActiveConfig()).toEqual({ host: "b", password: "stored-pw" });

    await manager.setActiveBackend({
      pluginId: "redis",
      config: { host: "b", password: SECRET_CLEAR_SENTINEL },
    });
    expect(used.at(-1)).toEqual({ host: "b" });
    expect(config.store.get("redis")).toEqual({ host: "b" });
  });

  test("warns when there are in-flight jobs during a switch", async () => {
    const memory = fakePlugin("memory", {
      queueFactory: () => new FakeQueue({ inFlight: 3 }),
    });
    const redis = fakePlugin("redis");
    const { manager } = makeManager([memory, redis]);
    // Create a queue so there is an in-flight count to report.
    manager.getQueue("emails");

    const result = await manager.setActiveBackend({ pluginId: "redis", config: {} });
    expect(result.warnings.some((w) => /in-flight/i.test(w))).toBe(true);
  });
});

describe("QueueManagerImpl — getAggregatedStats (scope narrowing)", () => {
  test("sums counts across queues and narrows scope to instance if any queue is instance-scoped", async () => {
    const clusterStats: QueueStats = {
      pending: 1,
      processing: 2,
      completed: 3,
      failed: 4,
      consumerGroups: 1,
      scope: "cluster",
    };
    const instanceStats: QueueStats = {
      pending: 10,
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
    manager.getQueue("a");
    manager.getQueue("b");

    const agg = await manager.getAggregatedStats();
    expect(agg.pending).toBe(11);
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
    manager.getQueue("a");
    manager.getQueue("b");

    await manager.shutdown();

    expect(queues).toHaveLength(2);
    for (const q of queues) {
      expect(q.stop).toHaveBeenCalled();
    }
  });
});

function capturingLogger(): { logger: Logger; errors: string[] } {
  const errors: string[] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (message: string) => {
      errors.push(message);
    },
  } as unknown as Logger;
  return { logger, errors };
}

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
    registry.register({ plugin: fakePlugin("memory"), owner: { pluginId: "queue-memory" } });
    registry.register({ plugin: bullmq, owner: { pluginId: "queue-bullmq" } });
    const { logger, errors } = capturingLogger();
    const manager = new QueueManagerImpl(registry, memoryConfigService(), logger);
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
      /unavailable.*queue-bullmq.*uninstalled/,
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
    registry.register({ plugin: bullmq, owner: { pluginId: "queue-bullmq" } });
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
      /not found/,
    );
  });
});
