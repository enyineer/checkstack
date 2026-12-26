import { describe, it, expect, mock } from "bun:test";
import { createCacheRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import { z } from "zod";
import { Versioned } from "@checkstack/common";

const user = { id: "test-user", accessRules: ["*"], roles: ["admin"] } as never;

function plugin({
  id,
  stats,
  listEntries,
  distributed,
}: {
  id: string;
  stats: boolean;
  listEntries: boolean;
  distributed: boolean;
}) {
  return {
    id,
    label: `${id} cache`,
    description: `The ${id} cache`,
    isDefault: id === "memory",
    capabilities: { distributed, persistent: false, stats, listEntries },
    config: new Versioned({ version: 1, schema: z.object({ maxEntries: z.number().optional() }) }),
  };
}

function manager({ active }: { active: ReturnType<typeof plugin> }) {
  const getStats = mock(async () => ({
    keyCount: 4,
    sizeBytes: 100,
    hits: 2,
    misses: 1,
    scope: "instance" as const,
  }));
  const listEntries = mock(async () => ({
    items: [{ key: "k", byteSize: 1, expiresAt: null }],
    total: 1,
    hasMore: false,
  }));
  return {
    getPlugins: mock(() => [active]),
    getPlugin: mock((id: string) => (id === active.id ? active : undefined)),
    getActivePlugin: mock(() => active.id),
    getActiveState: mock(() => ({ status: "active", pluginId: active.id })),
    // The runtime proxy ALWAYS has both methods; only the declaration decides.
    getProvider: mock(() => ({ getStats, listEntries })),
    testBackend: mock(async () => ({
      ok: false,
      message: "Cannot reach Redis.",
    })),
    setActiveBackend: mock(async () => {}),
    getConfigView: mock(async () => ({ config: {}, storedSecretFields: [] })),
    getStats,
    listEntries,
  };
}

describe("Cache router", () => {
  const router = createCacheRouter();

  it("getPlugins serves the registry metadata and the declared capabilities", async () => {
    const m = manager({
      active: plugin({
        id: "memory",
        stats: true,
        listEntries: true,
        distributed: false,
      }),
    });
    const context = createMockRpcContext({ user, cacheManager: m as never });
    const [first] = await call(router.getPlugins, undefined, { context });
    expect(first).toMatchObject({
      id: "memory",
      label: "memory cache",
      description: "The memory cache",
      isDefault: true,
      capabilities: {
        distributed: false,
        persistent: false,
        stats: true,
        listEntries: true,
      },
    });
  });

  it("getConfiguration returns the settings the running backend uses", async () => {
    const m = manager({
      active: plugin({ id: "memory", stats: true, listEntries: true, distributed: false }),
    });
    const context = createMockRpcContext({
      user,
      cacheManager: { ...m, getConfigView: mock(async () => ({ config: { maxEntries: 5 }, storedSecretFields: [] })) } as never,
    });
    const { config } = await call(router.getConfiguration, undefined, { context });
    expect(config).toEqual({ maxEntries: 5 });
  });

  it("getRuntimeStats reads the provider only when stats is DECLARED", async () => {
    const declared = manager({
      active: plugin({
        id: "memory",
        stats: true,
        listEntries: false,
        distributed: false,
      }),
    });
    const withStats = await call(router.getRuntimeStats, undefined, {
      context: createMockRpcContext({ user, cacheManager: declared as never }),
    });
    expect(withStats).toMatchObject({
      pluginId: "memory",
      keyCount: 4,
      hits: 2,
    });

    const undeclared = manager({
      active: plugin({
        id: "redis",
        stats: false,
        listEntries: false,
        distributed: true,
      }),
    });
    const withoutStats = await call(router.getRuntimeStats, undefined, {
      context: createMockRpcContext({
        user,
        cacheManager: undeclared as never,
      }),
    });
    expect(withoutStats).toMatchObject({
      pluginId: "redis",
      keyCount: null,
      hits: null,
    });
    expect(undeclared.getStats).not.toHaveBeenCalled();
  });

  it("listEntries answers supported:false when listEntries is not declared", async () => {
    const m = manager({
      active: plugin({
        id: "redis",
        stats: true,
        listEntries: false,
        distributed: true,
      }),
    });
    const result = await call(
      router.listEntries,
      { offset: 0, limit: 10, sortBy: "biggest" },
      { context: createMockRpcContext({ user, cacheManager: m as never }) },
    );
    expect(result).toEqual({
      supported: false,
      items: [],
      total: 0,
      hasMore: false,
    });
    expect(m.listEntries).not.toHaveBeenCalled();
  });

  it("listEntries lists when the backend declares it", async () => {
    const m = manager({
      active: plugin({
        id: "memory",
        stats: true,
        listEntries: true,
        distributed: false,
      }),
    });
    const result = await call(
      router.listEntries,
      { offset: 0, limit: 10, sortBy: "biggest" },
      { context: createMockRpcContext({ user, cacheManager: m as never }) },
    );
    expect(result.supported).toBe(true);
    expect(result.items).toHaveLength(1);
  });

  it("getConfiguration reports an unavailable backend instead of failing", async () => {
    const m = manager({
      active: plugin({
        id: "memory",
        stats: true,
        listEntries: true,
        distributed: false,
      }),
    });
    const context = createMockRpcContext({
      user,
      cacheManager: {
        ...m,
        getActivePlugin: mock(() => "redis"),
        getPlugin: mock(() => undefined),
        getActiveState: mock(() => ({
          status: "unavailable",
          pluginId: "redis",
          reason: "plugin 'cache-redis' was uninstalled",
        })),
      } as never,
    });
    const result = await call(router.getConfiguration, undefined, { context });
    expect(result).toMatchObject({
      pluginId: "redis",
      status: "unavailable",
      unavailableReason: "plugin 'cache-redis' was uninstalled",
    });
  });

  it("testConnection returns the manager's result, NOT_FOUND for an unknown backend", async () => {
    const m = manager({
      active: plugin({
        id: "redis",
        stats: true,
        listEntries: false,
        distributed: true,
      }),
    });
    const context = createMockRpcContext({ user, cacheManager: m as never });
    expect(
      await call(
        router.testConnection,
        { pluginId: "redis", config: {} },
        { context },
      ),
    ).toEqual({ ok: false, message: "Cannot reach Redis." });
    await expect(
      call(
        router.testConnection,
        { pluginId: "nope", config: {} },
        { context },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("updateConfiguration passes one object to the manager", async () => {
    const m = manager({
      active: plugin({
        id: "memory",
        stats: true,
        listEntries: true,
        distributed: false,
      }),
    });
    const context = createMockRpcContext({ user, cacheManager: m as never });
    const result = await call(
      router.updateConfiguration,
      { pluginId: "memory", config: {} },
      { context },
    );
    expect(result).toMatchObject({ pluginId: "memory", status: "active" });
    expect(m.setActiveBackend).toHaveBeenCalledWith({
      pluginId: "memory",
      config: {},
    });
  });
});
