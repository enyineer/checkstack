import { describe, it, expect, beforeEach } from "bun:test";
import { z } from "zod";
import { Versioned, type Logger } from "@checkstack/common";
import { CacheManagerImpl } from "./cache-manager";
import { CachePluginRegistryImpl } from "./cache-plugin-registry";
import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CacheStats,
} from "@checkstack/cache-api";
import { type ConfigService } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createMockLogger } from "@checkstack/test-utils-backend";

class FakeInMemoryCache implements CacheProvider {
  store = new Map<string, unknown>();
  hits = 0;
  misses = 0;

  async get<T>({ key }: { key: string }): Promise<T | undefined> {
    if (this.store.has(key)) {
      this.hits++;
      return this.store.get(key) as T;
    }
    this.misses++;
    return undefined;
  }
  async set<T>({ key, value }: { key: string; value: T; ttlMs?: number }): Promise<void> {
    this.store.set(key, value);
  }
  async delete({ key }: { key: string }): Promise<void> {
    this.store.delete(key);
  }
  async deleteByPrefix({ prefix }: { prefix: string }): Promise<number> {
    const keys = [...this.store.keys()].filter((key) => key.startsWith(prefix));
    for (const key of keys) this.store.delete(key);
    return keys.length;
  }
  async has({ key }: { key: string }): Promise<boolean> {
    return this.store.has(key);
  }
  async getStats(): Promise<CacheStats> {
    return {
      keyCount: this.store.size,
      sizeBytes: null,
      hits: this.hits,
      misses: this.misses,
      scope: "instance",
    };
  }
}

const memoryConfigSchema = z.record(z.string(), z.unknown());

const localCapabilities: CacheCapabilities = {
  distributed: false,
  persistent: false,
  stats: true,
  listEntries: false,
};

const createMemoryPlugin = (
  factory: () => FakeInMemoryCache,
): CachePlugin<unknown> => ({
  id: "memory",
  label: "Memory",
  isDefault: true,
  capabilities: localCapabilities,
  config: new Versioned({ version: 1, schema: memoryConfigSchema }),
  createProvider: () => factory(),
});

class StubConfigService implements ConfigService {
  store = new Map<string, unknown>();
  async set<T>({ id, data }: { id: string; data: T }) {
    this.store.set(id, data);
  }
  async get<T>({ id }: { id: string }): Promise<T | undefined> {
    return this.store.get(id) as T | undefined;
  }
  async getRedacted<T>({ id }: { id: string }): Promise<Partial<T> | undefined> {
    return this.store.get(id) as Partial<T> | undefined;
  }
  async getMany({ entries }: { entries: ReadonlyArray<{ id: string }> }) {
    return new Map(
      entries.flatMap(({ id }) => (this.store.has(id) ? [[id, this.store.get(id)] as const] : [])),
    ) as never;
  }
  async delete({ id }: { id: string }): Promise<void> {
    this.store.delete(id);
  }
  async list(): Promise<string[]> {
    return [...this.store.keys()];
  }
}

/** One instance: nothing to serialize against. */
const noLock = { withXactLock: async <T,>({ fn }: { fn: () => Promise<T> }) => fn() };

describe("CacheManagerImpl provider proxy", () => {
  let registry: CachePluginRegistryImpl;
  let configService: StubConfigService;
  let logger: Logger;
  let manager: CacheManagerImpl;
  let instances: FakeInMemoryCache[];

  beforeEach(() => {
    registry = new CachePluginRegistryImpl();
    configService = new StubConfigService();
    logger = createMockLogger() as unknown as Logger;
    instances = [];
    registry.register({
      plugin: createMemoryPlugin(() => {
        const inst = new FakeInMemoryCache();
        instances.push(inst);
        return inst;
      }),
      owner: { pluginId: "cache-test", firstParty: true },
    });
    manager = new CacheManagerImpl(registry, configService, logger, noLock);
  });

  it("returns the same proxy reference across calls", async () => {
    const a = manager.getProvider();
    const b = manager.getProvider();
    expect(a).toBe(b);
  });

  it("delegates writes to the active provider after loadConfiguration", async () => {
    const provider = manager.getProvider();
    await manager.loadConfiguration();
    await provider.set({ key: "foo", value: "bar" });
    expect(instances[0].store.get("foo")).toBe("bar");
  });

  it("serves as soon as the selected backend registered, so nothing cached while booting is lost", async () => {
    const shared = new FakeInMemoryCache();
    const redis = { ...createMemoryPlugin(() => shared), id: "redis", isDefault: false };
    const before = new CacheManagerImpl(registry, configService, logger, noLock);
    registry.register({ plugin: redis, owner: { pluginId: "cache-redis", firstParty: true } });
    await before.setActiveBackend({ pluginId: "redis", config: {} });
    shared.store.set("stale", 1);

    // The next start: the selection first, then the plugins one by one.
    const booting = new CachePluginRegistryImpl();
    const restarted = new CacheManagerImpl(booting, configService, logger, noLock);
    await restarted.loadSelection();
    const provider = restarted.getProvider();
    await provider.delete({ key: "stale" });
    booting.register({
      plugin: createMemoryPlugin(() => {
        throw new Error("not the selected backend");
      }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    booting.register({ plugin: redis, owner: { pluginId: "cache-redis", firstParty: true } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    // A later plugin's `init`.
    await provider.set({ key: "from-init", value: "kept" });
    await restarted.loadConfiguration();
    expect(shared.store.get("from-init")).toBe("kept");
    expect(shared.store.has("stale")).toBe(false);
    expect(restarted.getActiveState()).toEqual({ status: "active", pluginId: "redis" });
  });

  it("keeps a captured proxy reference live across setActiveBackend", async () => {
    await manager.loadConfiguration();
    const captured = manager.getProvider();
    await captured.set({ key: "before", value: 1 });

    await manager.setActiveBackend({ pluginId: "memory", config: {
      maxEntries: 5000,
      sweepIntervalMs: 30_000,
    } });

    // The captured reference must now write to the NEW active provider,
    // not the orphaned old one.
    await captured.set({ key: "after", value: 2 });

    const oldInstance = instances[0];
    const newInstance = instances.at(-1)!;
    expect(oldInstance).not.toBe(newInstance);
    expect(oldInstance.store.has("after")).toBe(false);
    expect(newInstance.store.has("after")).toBe(true);
  });

  it("getStats reads from the currently active provider", async () => {
    await manager.loadConfiguration();
    const provider = manager.getProvider();
    await provider.set({ key: "k1", value: "v1" });
    await provider.get({ key: "k1" }); // hit
    await provider.get({ key: "missing" }); // miss

    const stats = await provider.getStats!();
    expect(stats.keyCount).toBe(1);
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
  });

  it("getStats returns all-null when active provider has no getStats impl", async () => {
    // Plugin whose provider doesn't implement getStats.
    const minimalPlugin: CachePlugin<unknown> = {
      id: "noStats",
      label: "No stats",
      capabilities: { ...localCapabilities, stats: false },
      config: new Versioned({ version: 1, schema: memoryConfigSchema }),
      createProvider: (): CacheProvider => ({
        get: async () => undefined,
        set: async () => {},
        delete: async () => {},
        deleteByPrefix: async () => 0,
        has: async () => false,
      }),
    };
    registry.register({ plugin: minimalPlugin, owner: { pluginId: "cache-test-minimal", firstParty: true } });

    await manager.setActiveBackend({ pluginId: "noStats", config: {} });
    const stats = await manager.getProvider().getStats!();
    expect(stats).toEqual({
      keyCount: null,
      sizeBytes: null,
      hits: null,
      misses: null,
      scope: "instance",
    });
  });
});

describe("CachePluginRegistryImpl", () => {
  const plugin = (id: string) => ({
    ...createMemoryPlugin(() => new FakeInMemoryCache()),
    id,
    isDefault: false,
  });

  it("throws on a duplicate backend id naming both plugins, keeping the first", () => {
    const registry = new CachePluginRegistryImpl();
    const first = plugin("memory");
    registry.register({ plugin: first, owner: { pluginId: "cache-memory", firstParty: true } });
    expect(() =>
      registry.register({ plugin: plugin("memory"), owner: { pluginId: "cache-evil", firstParty: true } }),
    ).toThrow(/cache-memory.*cache-evil|cache-evil.*cache-memory/);
    expect(registry.getPlugin("memory")).toBe(first);
  });

  it("removes an uninstalled plugin's backend", () => {
    const registry = new CachePluginRegistryImpl();
    registry.register({ plugin: plugin("memory"), owner: { pluginId: "cache-memory", firstParty: true } });
    registry.register({ plugin: plugin("redis"), owner: { pluginId: "cache-redis", firstParty: true } });
    unregisterAllRegistriesByOwner({ pluginId: "cache-redis" });
    expect(registry.getPlugins().map((p) => p.id)).toEqual(["memory"]);
  });
});

/** A provider whose lifecycle and connection test are observable. */
class ObservableProvider extends FakeInMemoryCache {
  closed = false;
  connection: { ok: boolean; message: string } = { ok: true, message: "ready" };
  async close(): Promise<void> {
    this.closed = true;
  }
  async testConnection() {
    return this.connection;
  }
}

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

const distributedCapabilities: CacheCapabilities = {
  ...localCapabilities,
  distributed: true,
};

function observablePlugin({
  id,
  isDefault,
  capabilities = localCapabilities,
  instances,
}: {
  id: string;
  isDefault?: boolean;
  capabilities?: CacheCapabilities;
  instances: ObservableProvider[];
}): CachePlugin<unknown> {
  return {
    id,
    label: id,
    isDefault,
    capabilities,
    config: new Versioned({ version: 1, schema: memoryConfigSchema }),
    createProvider: () => {
      const instance = new ObservableProvider();
      instances.push(instance);
      return instance;
    },
  };
}

describe("CacheManagerImpl: the default backend is declared, not named", () => {
  it("starts on the backend that declares isDefault, whatever its id", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "in-process", isDefault: true, instances }),
      owner: { pluginId: "cache-in-process", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    expect(manager.getActivePlugin()).toBe("in-process");
    await manager.getProvider().set({ key: "k", value: 1 });
    expect(instances[0]?.store.get("k")).toBe(1);
  });

  it("a stored active id naming a non-default backend keeps resolving", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    registry.register({
      plugin: observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances }),
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    const config = new StubConfigService();
    const first = new CacheManagerImpl(registry, config, createMockLogger() as unknown as Logger, noLock);
    await first.loadConfiguration();
    await first.setActiveBackend({ pluginId: "redis", config: {} });

    const restarted = new CacheManagerImpl(registry, config, createMockLogger() as unknown as Logger, noLock);
    await restarted.loadConfiguration();
    expect(restarted.getActivePlugin()).toBe("redis");
    expect(restarted.getActiveState()).toEqual({ status: "active", pluginId: "redis" });
  });

  it("stays on the old backend when the switch cannot be saved", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    registry.register({
      plugin: observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances }),
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    const config = new StubConfigService();
    const manager = new CacheManagerImpl(registry, config, createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    config.set = () => Promise.reject(new Error("database is down"));
    await expect(
      manager.setActiveBackend({ pluginId: "redis", config: {} }),
    ).rejects.toThrow("database is down");
    expect(manager.getActivePlugin()).toBe("memory");
    await manager.getProvider().set({ key: "k", value: 1 });
    expect(instances[0]?.store.get("k")).toBe(1);
  });

  it("a second isDefault backend throws naming both plugins", () => {
    const registry = new CachePluginRegistryImpl();
    registry.register({
      plugin: observablePlugin({ id: "a", isDefault: true, instances: [] }),
      owner: { pluginId: "cache-a", firstParty: true },
    });
    expect(() =>
      registry.register({
        plugin: observablePlugin({ id: "b", isDefault: true, instances: [] }),
        owner: { pluginId: "cache-b", firstParty: true },
      }),
    ).toThrow(/cache-b.*cache-a|cache-a.*cache-b/);
    expect(registry.getPlugin("b")).toBeUndefined();
  });

  it("a default backend whose config has a required field is rejected", () => {
    const registry = new CachePluginRegistryImpl();
    const plugin: CachePlugin<unknown> = {
      ...observablePlugin({ id: "needs-host", isDefault: true, instances: [] }),
      config: new Versioned({
        version: 1,
        schema: z.object({ host: z.string().max(100).describe("Host") }),
      }),
    };
    expect(() =>
      registry.register({ plugin, owner: { pluginId: "cache-needs-host", firstParty: true } }),
    ).toThrow(/default backend must start with an empty config/);
  });
});

describe("CacheManagerImpl: provider lifecycle", () => {
  it("closes the old provider when the backend is switched", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    registry.register({
      plugin: observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances }),
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    const first = instances[0]!;
    await manager.setActiveBackend({ pluginId: "redis", config: {} });
    expect(first.closed).toBe(true);
  });

  it("an uninstalled plugin's provider is dropped, closed and reported loudly", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    registry.register({
      plugin: observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances }),
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    const { logger, errors } = capturingLogger();
    const manager = new CacheManagerImpl(registry, new StubConfigService(), logger, noLock);
    await manager.loadConfiguration();
    await manager.setActiveBackend({ pluginId: "redis", config: {} });
    const redisInstance = instances.at(-1)!;
    const proxy = manager.getProvider();
    await proxy.set({ key: "k", value: "v" });
    expect(redisInstance.store.get("k")).toBe("v");

    unregisterAllRegistriesByOwner({ pluginId: "cache-redis" });
    await Promise.resolve();

    // The dead backend is closed and no longer written to...
    expect(redisInstance.closed).toBe(true);
    await proxy.set({ key: "after", value: 1 });
    expect(redisInstance.store.has("after")).toBe(false);
    // ...reads miss instead of serving the dead backend's data...
    expect(await proxy.get({ key: "k" })).toBeUndefined();
    // ...and the manager says why, in state and in the log.
    const state = manager.getActiveState();
    expect(state.status).toBe("unavailable");
    expect(state).toMatchObject({ pluginId: "redis" });
    expect(errors.join("\n")).toContain("was removed with its plugin");
    // It does NOT quietly fall back to another backend.
    expect(manager.getActivePlugin()).toBe("redis");
  });

  it("rebuilds the provider when the plugin is installed again", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const redis = observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances });
    registry.register({ plugin: redis, owner: { pluginId: "cache-redis", firstParty: true } });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    await manager.setActiveBackend({ pluginId: "redis", config: {} });
    unregisterAllRegistriesByOwner({ pluginId: "cache-redis" });
    expect(manager.getActiveState().status).toBe("unavailable");

    registry.register({ plugin: redis, owner: { pluginId: "cache-redis", firstParty: true } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(manager.getActiveState()).toEqual({ status: "active", pluginId: "redis" });
    await manager.getProvider().set({ key: "again", value: 1 });
    expect(instances.at(-1)?.store.get("again")).toBe(1);
  });
});

describe("CacheManagerImpl: testBackend", () => {
  it("reports the provider's own connection outcome and closes the probe provider", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    const ok = await manager.testBackend({ pluginId: "memory", config: {} });
    expect(ok).toMatchObject({ ok: true, message: "ready" });
    expect(instances[0]?.closed).toBe(true);

    // eslint-disable-next-line unicorn/consistent-function-scoping
    const failing = new ObservableProvider();
    failing.connection = { ok: false, message: "Cannot reach Redis." };
    registry.register({
      plugin: {
        ...observablePlugin({ id: "down", instances: [] }),
        createProvider: () => failing,
      },
      owner: { pluginId: "cache-down", firstParty: true },
    });
    const bad = await manager.testBackend({ pluginId: "down", config: {} });
    expect(bad).toMatchObject({ ok: false, message: "Cannot reach Redis." });
  });

  it("probes a backend without testConnection with a write round trip", async () => {
    const registry = new CachePluginRegistryImpl();
    registry.register({
      plugin: createMemoryPlugin(() => new FakeInMemoryCache()),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    expect(await manager.testBackend({ pluginId: "memory", config: {} })).toMatchObject({ ok: true });
  });

  it("a provider that throws on creation is a failed outcome, not an error", async () => {
    const registry = new CachePluginRegistryImpl();
    registry.register({
      plugin: {
        ...observablePlugin({ id: "boom", instances: [] }),
        createProvider: () => {
          throw new Error("no route to host");
        },
      },
      owner: { pluginId: "cache-boom", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    const result = await manager.testBackend({ pluginId: "boom", config: {} });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("no route to host");
  });

  it("does not switch when the connection test fails", async () => {
    const registry = new CachePluginRegistryImpl();
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances: [] }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const down = new ObservableProvider();
    down.connection = { ok: false, message: "Cannot reach Redis." };
    registry.register({
      plugin: { ...observablePlugin({ id: "redis", instances: [] }), createProvider: () => down },
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    const manager = new CacheManagerImpl(registry, new StubConfigService(), createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    await expect(manager.setActiveBackend({ pluginId: "redis", config: {} })).rejects.toThrow(
      /Cannot reach Redis/,
    );
    expect(manager.getActivePlugin()).toBe("memory");
  });

  it("an unknown backend is an error, not a result", async () => {
    const manager = new CacheManagerImpl(
      new CachePluginRegistryImpl(),
      new StubConfigService(),
      createMockLogger() as unknown as Logger, noLock);
    await expect(manager.testBackend({ pluginId: "nope", config: {} })).rejects.toThrow(/is not installed/);
  });
});

describe("CacheManagerImpl: following a switch made on another pod", () => {
  it("swaps its own provider when the shared pointer moved, and closes the old one", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    registry.register({
      plugin: observablePlugin({ id: "redis", capabilities: distributedCapabilities, instances }),
      owner: { pluginId: "cache-redis", firstParty: true },
    });
    // One shared config store = the one database every pod reads.
    const shared = new StubConfigService();
    const podA = new CacheManagerImpl(registry, shared, createMockLogger() as unknown as Logger, noLock);
    const podB = new CacheManagerImpl(registry, shared, createMockLogger() as unknown as Logger, noLock);
    await podA.loadConfiguration();
    await podB.loadConfiguration();
    expect(podB.getActivePlugin()).toBe("memory");
    expect(podB.getProvider().isShared?.()).toBe(false);
    const bMemory = instances[1]!;

    await podA.setActiveBackend({ pluginId: "redis", config: {} });
    // Pod B still serves the old backend until it polls.
    expect(podB.getActivePlugin()).toBe("memory");

    await podB.pollOnce();
    expect(podB.getActivePlugin()).toBe("redis");
    expect(podB.getProvider().isShared?.()).toBe(true);
    expect(bMemory.closed).toBe(true);
    await podB.getProvider().set({ key: "k", value: 1 });
    expect(instances.at(-1)?.store.get("k")).toBe(1);
    expect(podB.getActiveState()).toEqual({ status: "active", pluginId: "redis" });

    // Nothing moved: a second poll changes nothing.
    const count = instances.length;
    await podB.pollOnce();
    expect(instances).toHaveLength(count);
  });
});

describe("CacheManagerImpl: a switch made elsewhere while the database fails", () => {
  it("keeps the old cache and follows on the next poll", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const shared = new StubConfigService();
    const failing = new StubConfigService();
    failing.store = shared.store;
    const podA = new CacheManagerImpl(registry, shared, createMockLogger() as unknown as Logger, noLock);
    const podB = new CacheManagerImpl(registry, failing, createMockLogger() as unknown as Logger, noLock);
    await podA.loadConfiguration();
    await podB.loadConfiguration();
    const old = instances[1]!;
    await podA.setActiveBackend({ pluginId: "memory", config: {} });

    const read = failing.get.bind(failing);
    let failures = 1;
    failing.get = async (args) => {
      if (args.id === "memory" && failures-- > 0) throw new Error("database restart");
      return read(args);
    };
    await podB.pollOnce();
    expect(failures).toBe(0);
    await podB.getProvider().set({ key: "k", value: 1 });
    expect(old.store.get("k")).toBe(1);
    expect(old.closed).toBe(false);

    await podB.pollOnce();
    expect(old.closed).toBe(true);
    await podB.getProvider().set({ key: "k", value: 2 });
    expect(await podB.getProvider().get<number>({ key: "k" })).toBe(2);
    expect(old.store.get("k")).toBe(1);
  });
});

describe("CacheManagerImpl: while the platform starts", () => {
  it("carries out deletes on the backend once it serves; values are not kept", async () => {
    const registry = new CachePluginRegistryImpl();
    // A shared cache that still holds what the previous version stored.
    const shared = new FakeInMemoryCache();
    shared.store.set("auth:role:1", "stale");
    shared.store.set("auth:rules:a", "stale");
    shared.store.set("other", "kept");
    const manager = new CacheManagerImpl(
      registry,
      new StubConfigService(),
      createMockLogger() as unknown as Logger, noLock);
    const cache = manager.getProvider();
    await cache.delete({ key: "auth:role:1" });
    await cache.deleteByPrefix({ prefix: "auth:rules:" });
    await cache.set({ key: "early", value: 1 });
    expect(await cache.get({ key: "early" })).toBeUndefined();

    registry.register({
      plugin: createMemoryPlugin(() => shared),
      owner: { pluginId: "cache-test", firstParty: true },
    });
    await manager.loadConfiguration();
    expect([...shared.store.keys()]).toEqual(["other"]);

    await cache.set({ key: "now", value: 1 });
    expect(shared.store.get("now")).toBe(1);
  });
});

describe("CacheManagerImpl: switches made on two instances", () => {
  it("each switch gets its own version and both instances end on the last one", async () => {
    const registry = new CachePluginRegistryImpl();
    for (const id of ["memory", "one", "two"]) {
      registry.register({
        plugin: observablePlugin({ id, isDefault: id === "memory", instances: [] }),
        owner: { pluginId: `cache-${id}`, firstParty: true },
      });
    }
    const shared = new StubConfigService();
    const podA = new CacheManagerImpl(registry, shared, createMockLogger() as unknown as Logger, noLock);
    const podB = new CacheManagerImpl(registry, shared, createMockLogger() as unknown as Logger, noLock);
    await podA.loadConfiguration();
    await podB.loadConfiguration();

    await podA.setActiveBackend({ pluginId: "one", config: {} });
    await podB.setActiveBackend({ pluginId: "two", config: {} });
    await podA.pollOnce();
    await podB.pollOnce();

    expect([podA.getActivePlugin(), podB.getActivePlugin()]).toEqual(["two", "two"]);
  });
});

describe("CacheManagerImpl: the config cannot be read at boot", () => {
  it("is reported, tried again, and keeps the deletes made meanwhile", async () => {
    const registry = new CachePluginRegistryImpl();
    const instances: ObservableProvider[] = [];
    registry.register({
      plugin: observablePlugin({ id: "memory", isDefault: true, instances }),
      owner: { pluginId: "cache-memory", firstParty: true },
    });
    const config = new StubConfigService();
    const read = config.get.bind(config);
    let failures = 1;
    config.get = async (args) => {
      if (args.id === "memory" && failures-- > 0) throw new Error("database restart");
      return read(args);
    };
    const manager = new CacheManagerImpl(registry, config, createMockLogger() as unknown as Logger, noLock);
    await manager.loadConfiguration();
    expect(manager.getActiveState().status).toBe("unavailable");
    await manager.getProvider().delete({ key: "stale" });

    await manager.pollOnce();

    expect(manager.getActiveState().status).toBe("active");
    await manager.getProvider().set({ key: "k", value: 1 });
    expect(await manager.getProvider().get<number>({ key: "k" })).toBe(1);
  });
});
