import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import {
  createBackendPlugin,
  createExtensionPoint,
  createServiceRef,
  type CleanupHandler,
  type PluginReadinessCheck,
} from "@checkstack/backend-api";
import { createHostServiceRef } from "@checkstack/backend-api/host";
import type { AccessRule, PluginMetadata } from "@checkstack/common";
import type { AnyContractRouter } from "@orpc/contract";
import { ServiceRegistry } from "../services/service-registry";
import { createExtensionPointManager } from "./extension-points";
import { registerPlugin, type PluginLoaderDeps } from "./plugin-loader";
import type { PendingInit } from "./types";

/**
 * The `env` a plugin registers through: every method takes one typed object,
 * `register` may be async (the loader awaits it), cleanups carry a name and a
 * reason, and readiness probes are namespaced by the plugin that owns them.
 */

function makeDeps(registry: ServiceRegistry) {
  const readiness: Array<{ pluginId: string; check: PluginReadinessCheck }> =
    [];
  const deps: PluginLoaderDeps = {
    registry,
    pluginRpcRouters: new Map<string, unknown>(),
    pluginHttpHandlers: new Map<string, (req: Request) => Promise<Response>>(),
    extensionPointManager: createExtensionPointManager(),
    registeredAccessRules: [] as (AccessRule & { pluginId: string })[],
    getAllAccessRules: () => [],
    registerContractAccessRules: () => {},
    registerReadinessCheck: (args) => {
      readiness.push(args);
    },
    registeredCapabilities: [],
    shutdownHooks: new Map(),
    getAllCapabilities: () => [],
    getResourceKinds: () => [],
    getAnonymousUsableAccessRuleIds: () => [],
    db: {} as PluginLoaderDeps["db"],
    pluginMetadataRegistry: new Map<string, PluginMetadata>(),
    cleanupHandlers: new Map<string, CleanupHandler[]>(),
    pluginContractRegistry: new Map<string, AnyContractRouter>(),
  };
  return { deps, readiness };
}

describe("env API: typed object arguments", () => {
  it("registers a service from { ref, impl }", async () => {
    const registry = new ServiceRegistry();
    const { deps } = makeDeps(registry);
    const ref = createServiceRef<{ ping: () => string }>("provided.service");
    const impl = { ping: () => "pong" };
    await registerPlugin({
      backendPlugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "provider" }),
        register(env) {
          env.registerService({ ref, impl });
        },
      }),
      pluginPath: "",
      pendingInits: [],
      providedBy: new Map(),
      deps,
    });
    expect(await registry.get(ref, testPluginMetadata({ pluginId: "consumer" }))).toBe(impl);
  });

  it("offers an extension point from { ref, create }", async () => {
    const { deps } = makeDeps(new ServiceRegistry());
    const ref = createExtensionPoint<{ add(args: { value: string }): void }>({
      id: "owner.things",
      description: "Things.",
    });
    const added: string[] = [];
    await registerPlugin({
      backendPlugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "owner" }),
        register(env) {
          env.registerExtensionPoint({
            ref,
            create: () => ({ add: ({ value }) => void added.push(value) }),
          });
        },
      }),
      pluginPath: "",
      pendingInits: [],
      providedBy: new Map(),
      deps,
    });
    deps.extensionPointManager
      .getExtensionPoint({ ref, plugin: testPluginMetadata({ pluginId: "contributor" }) })
      .add({ value: "a" });
    expect(added).toEqual(["a"]);
    expect(
      deps.extensionPointManager
        .list()
        .find((point) => point.id === "owner.things")?.description,
    ).toBe("Things.");
  });

  it("stores each cleanup with its name", async () => {
    const { deps } = makeDeps(new ServiceRegistry());
    await registerPlugin({
      backendPlugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "cleaner" }),
        register(env) {
          env.registerCleanup({ name: "stop-timer", run: async () => {} });
        },
      }),
      pluginPath: "",
      pendingInits: [],
      providedBy: new Map(),
      deps,
    });
    expect(deps.cleanupHandlers.get("cleaner")?.map((c) => c.name)).toEqual([
      "stop-timer",
    ]);
  });
});

describe("env API: async register", () => {
  it("waits for an async register before the plugin counts as registered", async () => {
    const { deps } = makeDeps(new ServiceRegistry());
    const pendingInits: PendingInit[] = [];
    await registerPlugin({
      backendPlugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "late" }),
        async register(env) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          env.registerInit({ deps: {}, init: async () => {} });
        },
      }),
      pluginPath: "",
      pendingInits,
      providedBy: new Map(),
      deps,
    });
    expect(pendingInits.map((p) => p.metadata.pluginId)).toEqual(["late"]);
  });

  it("surfaces a rejected register to the loader", async () => {
    const { deps } = makeDeps(new ServiceRegistry());
    await expect(
      registerPlugin({
        backendPlugin: createBackendPlugin({
          metadata: testPluginMetadata({ pluginId: "broken" }),
          async register() {
            throw new Error("cannot declare");
          },
        }),
        pluginPath: "",
        pendingInits: [],
        providedBy: new Map(),
        deps,
      }),
    ).rejects.toThrow("cannot declare");
  });
});

describe("env API: readiness checks", () => {
  it("hands the host the probe with the owning plugin id", async () => {
    const { deps, readiness } = makeDeps(new ServiceRegistry());
    await registerPlugin({
      backendPlugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "pool" }),
        register(env) {
          env.registerReadinessCheck({
            name: "connected",
            label: "Pool is connected",
            critical: true,
            check: async () => ({ ok: true }),
          });
        },
      }),
      pluginPath: "",
      pendingInits: [],
      providedBy: new Map(),
      deps,
    });
    expect(readiness.map((r) => [r.pluginId, r.check.name])).toEqual([
      ["pool", "connected"],
    ]);
  });
});

describe("host services", () => {
  const ref = createHostServiceRef<{ secret: string }>("test.hostService");

  it("resolves for a plugin that ships with the platform", async () => {
    const registry = new ServiceRegistry();
    registry.register(ref, { secret: "s" });
    expect(await registry.get(ref, testPluginMetadata({ pluginId: "auth" }))).toEqual({
      secret: "s",
    });
  });

  it("is refused to a runtime-installed plugin, until it is uninstalled", async () => {
    const registry = new ServiceRegistry();
    registry.register(ref, { secret: "s" });
    registry.denyHostServices({ pluginId: "third-party" });
    await expect(
      registry.get(ref, testPluginMetadata({ pluginId: "third-party" })),
    ).rejects.toThrow(/host service/);
    // A plugin-facing service still resolves for the same plugin.
    const plain = createServiceRef<string>("test.plain");
    registry.register(plain, "ok");
    expect(await registry.get(plain, testPluginMetadata({ pluginId: "third-party" }))).toBe("ok");
    registry.allowHostServices({ pluginId: "third-party" });
    expect(await registry.get(ref, testPluginMetadata({ pluginId: "third-party" }))).toEqual({
      secret: "s",
    });
  });
});
