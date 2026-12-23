import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect, mock, beforeEach } from "bun:test";
import {
  createServiceRef,
  createExtensionPoint,
  createBackendPlugin,
  ServiceRef,
  coreServices,
  queueBackendExtensionPoint,
} from "@checkstack/backend-api";
import {
  createMockLogger,
  createMockEventBus,
  createMockQueueManager,
  createMockDb,
} from "@checkstack/test-utils-backend";
import { sortPlugins } from "./plugin-manager/dependency-sorter";
import { apiDocsCapabilities } from "@checkstack/api-docs-common";
import { hostServices } from "@checkstack/backend-api/host";
import { pluginmanagerCapabilities } from "@checkstack/pluginmanager-common/host";

// Note: ./db and ./logger are mocked via test-preload.ts (bunfig.toml preload)
// This ensures mocks are in place BEFORE any module imports them

import { PluginManager } from "./plugin-manager";

describe("PluginManager", () => {
  let pluginManager: PluginManager;

  beforeEach(() => {
    pluginManager = new PluginManager();
  });

  describe("Service Registration", () => {
    it("should register and retrieve a global service", async () => {
      const testServiceRef = createServiceRef<{ foo: string }>({ plugin: { pluginId: "test" }, id: "service" });
      const testImpl = { foo: "bar" };

      pluginManager.registerService({ ref: testServiceRef, impl: testImpl });
      const retrieved = await pluginManager.getService(testServiceRef);

      expect(retrieved).toBe(testImpl);
    });

    it("should return undefined for unregistered service", async () => {
      const testServiceRef = createServiceRef<{ foo: string }>({ plugin: { pluginId: "test" }, id: "service" });
      const retrieved = await pluginManager.getService(testServiceRef);

      expect(retrieved).toBeUndefined();
    });
  });

  describe("Extension Points", () => {
    interface TestExtensionPoint {
      addThing(name: string): void;
    }
    const contributor = testPluginMetadata({ pluginId: "contributor" });
    const otherContributor = testPluginMetadata({ pluginId: "other" });

    it("should bind the handle to the calling plugin", () => {
      const testEPRef = createExtensionPoint<TestExtensionPoint>({ plugin: { pluginId: "test" }, id: "ep" });
      const seen: string[] = [];

      pluginManager.registerExtensionPoint({
        ref: testEPRef,
        create: ({ plugin }) => ({
        addThing: (name) => {
          seen.push(`${plugin.pluginId}:${name}`);
        },
      }),
      });

      pluginManager
        .getExtensionPoint({ ref: testEPRef, plugin: contributor })
        .addThing("a");
      pluginManager
        .getExtensionPoint({ ref: testEPRef, plugin: otherContributor })
        .addThing("b");

      expect(seen).toEqual(["contributor:a", "other:b"]);
    });

    it("should buffer calls made before the owner registers and replay them in order", () => {
      const testEPRef = createExtensionPoint<TestExtensionPoint>({ plugin: { pluginId: "test" }, id: "ep" });
      const seen: string[] = [];

      // 1. A contributor (initialised first) takes its handle and uses it.
      const ep = pluginManager.getExtensionPoint({
        ref: testEPRef,
        plugin: contributor,
      });
      ep.addThing("first");
      ep.addThing("second");
      pluginManager
        .getExtensionPoint({ ref: testEPRef, plugin: otherContributor })
        .addThing("third");
      expect(seen).toEqual([]);

      // 2. The owner registers later: buffered calls are replayed per caller.
      pluginManager.registerExtensionPoint({
        ref: testEPRef,
        create: ({ plugin }) => ({
        addThing: (name) => {
          seen.push(`${plugin.pluginId}:${name}`);
        },
      }),
      });
      expect(seen).toEqual(["contributor:first", "contributor:second", "other:third"]);

      // 3. Later calls on the same handle go straight through.
      ep.addThing("fourth");
      expect(seen.at(-1)).toBe("contributor:fourth");
    });

    it("should hand the same handle to the same plugin", () => {
      const testEPRef = createExtensionPoint<TestExtensionPoint>({ plugin: { pluginId: "test" }, id: "ep" });
      expect(
        pluginManager.getExtensionPoint({ ref: testEPRef, plugin: contributor }),
      ).toBe(
        pluginManager.getExtensionPoint({ ref: testEPRef, plugin: contributor }),
      );
    });
  });

  describe("sortPlugins (Topological Sort)", () => {
    it("should sort plugins based on their dependencies", () => {
      const s1 = createServiceRef<unknown>({ plugin: { pluginId: "test" }, id: "service-1" });
      const s2 = createServiceRef<unknown>({ plugin: { pluginId: "test" }, id: "service-2" });

      const pendingInits = [
        {
          metadata: testPluginMetadata({ pluginId: "consumer" }),
          deps: { d1: s1, d2: s2 } as Record<string, ServiceRef<unknown>>,
        },
        {
          metadata: testPluginMetadata({ pluginId: "provider-1" }),
          deps: {} as Record<string, ServiceRef<unknown>>,
        },
        {
          metadata: testPluginMetadata({ pluginId: "provider-2" }),
          deps: { d1: s1 } as Record<string, ServiceRef<unknown>>,
        },
      ];

      const providedBy = new Map([
        [s1.id, "provider-1"],
        [s2.id, "provider-2"],
      ]);

      const sorted = sortPlugins({
        pendingInits,
        providedBy,
        logger: createMockLogger(),
      });

      // provider-1 must come before consumer and provider-2
      // provider-2 must come before consumer
      expect(sorted.indexOf("provider-1")).toBeLessThan(
        sorted.indexOf("consumer"),
      );
      expect(sorted.indexOf("provider-1")).toBeLessThan(
        sorted.indexOf("provider-2"),
      );
      expect(sorted.indexOf("provider-2")).toBeLessThan(
        sorted.indexOf("consumer"),
      );
    });

    it("should throw error on circular dependency", () => {
      const s1 = createServiceRef<unknown>({ plugin: { pluginId: "test" }, id: "service-1" });
      const s2 = createServiceRef<unknown>({ plugin: { pluginId: "test" }, id: "service-2" });

      const pendingInits = [
        { metadata: testPluginMetadata({ pluginId: "p1" }), deps: { d: s2 } },
        { metadata: testPluginMetadata({ pluginId: "p2" }), deps: { d: s1 } },
      ];

      const providedBy = new Map([
        [s1.id, "p1"],
        [s2.id, "p2"],
      ]);

      expect(() =>
        sortPlugins({ pendingInits, providedBy, logger: createMockLogger() }),
      ).toThrow(
        "Plugins depend on each other: p1 (needs service 'test.service-2') -> p2 (needs service 'test.service-1') -> p1.",
      );
    });

    describe("Queue Plugin Ordering", () => {
      it("should initialize queue plugin providers before queue consumers", () => {
        const queueManagerRef = createServiceRef<unknown>({
          plugin: { pluginId: "core" },
          id: "queueManager",
        });

        const pendingInits = [
          {
            metadata: testPluginMetadata({ pluginId: "queue-consumer" }),
            deps: { queueManager: queueManagerRef } as Record<
              string,
              ServiceRef<unknown>
            >,
          },
          {
            metadata: testPluginMetadata({ pluginId: "queue-provider" }),
            deps: {} as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
        ];

        const providedBy = new Map<string, string>();
        const sorted = sortPlugins({
          pendingInits,
          providedBy,
          logger: createMockLogger(),
        });

        // Queue provider should come before queue consumer
        expect(sorted.indexOf("queue-provider")).toBeLessThan(
          sorted.indexOf("queue-consumer"),
        );
      });

      it("should handle multiple queue providers and consumers", () => {
        const queueManagerRef = createServiceRef<unknown>({
          plugin: { pluginId: "core" },
          id: "queueManager",
        });
        const loggerRef = createServiceRef<unknown>({ plugin: { pluginId: "core" }, id: "logger" });

        const pendingInits = [
          {
            metadata: testPluginMetadata({ pluginId: "consumer-1" }),
            deps: { queueManager: queueManagerRef } as Record<
              string,
              ServiceRef<unknown>
            >,
          },
          {
            metadata: testPluginMetadata({ pluginId: "provider-1" }),
            deps: {} as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
          {
            metadata: testPluginMetadata({ pluginId: "consumer-2" }),
            deps: { queueManager: queueManagerRef } as Record<
              string,
              ServiceRef<unknown>
            >,
          },
          {
            metadata: testPluginMetadata({ pluginId: "provider-2" }),
            deps: {} as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
          {
            metadata: testPluginMetadata({ pluginId: "unrelated" }),
            deps: { logger: loggerRef } as Record<string, ServiceRef<unknown>>,
          },
        ];

        const providedBy = new Map<string, string>();
        const sorted = sortPlugins({
          pendingInits,
          providedBy,
          logger: createMockLogger(),
        });

        // All providers should come before all consumers
        const provider1Index = sorted.indexOf("provider-1");
        const provider2Index = sorted.indexOf("provider-2");
        const consumer1Index = sorted.indexOf("consumer-1");
        const consumer2Index = sorted.indexOf("consumer-2");

        expect(provider1Index).toBeLessThan(consumer1Index);
        expect(provider1Index).toBeLessThan(consumer2Index);
        expect(provider2Index).toBeLessThan(consumer1Index);
        expect(provider2Index).toBeLessThan(consumer2Index);
      });

      it("should respect existing service dependencies while prioritizing queue plugins", () => {
        const queueManagerRef = createServiceRef<unknown>({
          plugin: { pluginId: "core" },
          id: "queueManager",
        });
        const customServiceRef = createServiceRef<unknown>({ plugin: { pluginId: "custom" }, id: "service" });
        const loggerRef = createServiceRef<unknown>({ plugin: { pluginId: "core" }, id: "logger" });

        const pendingInits = [
          {
            metadata: testPluginMetadata({ pluginId: "queue-consumer" }),
            deps: {
              queueManager: queueManagerRef,
              customService: customServiceRef,
            } as Record<string, ServiceRef<unknown>>,
          },
          {
            metadata: testPluginMetadata({ pluginId: "queue-provider" }),
            deps: {} as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
          {
            metadata: testPluginMetadata({ pluginId: "provider-plugin" }),
            deps: { logger: loggerRef } as Record<string, ServiceRef<unknown>>,
          },
        ];

        const providedBy = new Map<string, string>([
          [customServiceRef.id, "provider-plugin"],
        ]);

        const sorted = sortPlugins({
          pendingInits,
          providedBy,
          logger: createMockLogger(),
        });

        // Queue provider should come before queue consumer
        const queueProviderIndex = sorted.indexOf("queue-provider");
        const queueConsumerIndex = sorted.indexOf("queue-consumer");
        expect(queueProviderIndex).toBeLessThan(queueConsumerIndex);

        // Provider plugin should come before queue consumer (due to service dependency)
        const providerPluginIndex = sorted.indexOf("provider-plugin");
        expect(providerPluginIndex).toBeLessThan(queueConsumerIndex);
      });

      it("should handle plugins that both provide and consume queues", () => {
        const queueManagerRef = createServiceRef<unknown>({
          plugin: { pluginId: "core" },
          id: "queueManager",
        });

        const pendingInits = [
          {
            metadata: testPluginMetadata({ pluginId: "dual-plugin" }),
            deps: {
              queueManager: queueManagerRef,
            } as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
          {
            metadata: testPluginMetadata({ pluginId: "consumer-only" }),
            deps: { queueManager: queueManagerRef } as Record<
              string,
              ServiceRef<unknown>
            >,
          },
        ];

        const providedBy = new Map<string, string>();
        const sorted = sortPlugins({
          pendingInits,
          providedBy,
          logger: createMockLogger(),
        });

        // Dual plugin should come before consumer-only
        const dualIndex = sorted.indexOf("dual-plugin");
        const consumerIndex = sorted.indexOf("consumer-only");
        expect(dualIndex).toBeLessThan(consumerIndex);
      });

      it("should not create circular dependencies with queue ordering", () => {
        const queueManagerRef = createServiceRef<unknown>({
          plugin: { pluginId: "core" },
          id: "queueManager",
        });

        const pendingInits = [
          {
            metadata: testPluginMetadata({ pluginId: "queue-provider" }),
            deps: {} as Record<string, ServiceRef<unknown>>,
            contributes: [queueBackendExtensionPoint],
          },
          {
            metadata: testPluginMetadata({ pluginId: "queue-consumer" }),
            deps: { queueManager: queueManagerRef } as Record<
              string,
              ServiceRef<unknown>
            >,
          },
        ];

        const providedBy = new Map<string, string>();

        // Should not throw
        expect(() => {
          sortPlugins({ pendingInits, providedBy, logger: createMockLogger() });
        }).not.toThrow();
      });
    });
  });

  describe("Access Rule Registration", () => {
    it("should store access rules in the registry", () => {
      // Access rules are now stored directly via the registeredAccessRules array
      // and hooks are emitted in Phase 3 (afterPluginsReady)
      const perms = (
        pluginManager as unknown as {
          registeredAccessRules: {
            pluginId: string;
            id: string;
            resource: string;
            level: string;
            description: string;
          }[];
        }
      ).registeredAccessRules;

      // Add access rules directly (simulating what plugin-loader does)
      perms.push({
        pluginId: "test-plugin",
        id: "test-plugin.test.accessRule",
        resource: "test",
        level: "read",
        description: "Test access rule",
      });

      // getAllAccessRules should return them (without pluginId in the output)
      const all = pluginManager.getAllAccessRules();
      expect(all.length).toBe(1);
      expect(all[0].id).toBe("test-plugin.test.accessRule");
      expect(all[0].description).toBe("Test access rule");
    });

    it("should aggregate access rules from multiple plugins", () => {
      const perms = (
        pluginManager as unknown as {
          registeredAccessRules: {
            pluginId: string;
            id: string;
            resource: string;
            level: string;
            description: string;
          }[];
        }
      ).registeredAccessRules;

      perms.push(
        {
          pluginId: "plugin-1",
          id: "plugin-1.perm.1",
          resource: "perm",
          level: "read",
          description: "Access Rule 1",
        },
        {
          pluginId: "plugin-1",
          id: "plugin-1.perm.2",
          resource: "perm",
          level: "manage",
          description: "Access Rule 2",
        },
        {
          pluginId: "plugin-2",
          id: "plugin-2.perm.3",
          resource: "perm",
          level: "read",
          description: "Access Rule 3",
        },
      );

      const all = pluginManager.getAllAccessRules();
      expect(all.length).toBe(3);
    });
  });

  describe("loadPlugins", () => {
    it("should discover and initialize plugins", async () => {
      const mockRouter = {
        route: mock(),
        all: mock(),
        newResponse: mock(),
      } as never;

      // Mock dynamic imports
      const testBackendInit = mock(async () => {});

      const testPlugin = createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "test-backend" }),
        register(env) {
          env.registerInit({ deps: {}, init: testBackendInit });
        },
      });

      // Register mock services since core-services is mocked as no-op
      pluginManager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() }
      );
      pluginManager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
      pluginManager.registerService({ ref: coreServices.database, impl: createMockDb() as never }
      );

      // Use manual plugin injection with skipDiscovery to avoid loading real plugins
      await pluginManager.loadPlugins(mockRouter, [testPlugin], {
        skipDiscovery: true,
      });

      expect(testBackendInit).toHaveBeenCalled();
    });

    it("initializes every plugin across the two-pass (migrate-all, then init-all) loop", async () => {
      const mockRouter = {
        route: mock(),
        all: mock(),
        newResponse: mock(),
      } as never;

      // Boot runs migrations for all plugins in pass 1, then inits in pass 2.
      // Manual test plugins have no plugin path so pass 1 is a no-op for them;
      // this guards that pass 2 still initializes EVERY plugin (the split loop
      // doesn't drop any) and follows topological order.
      const initOrder: string[] = [];
      const makePlugin = (pluginId: string) =>
        createBackendPlugin({
          metadata: testPluginMetadata({ pluginId }),
          register(env) {
            env.registerInit({
              deps: {},
              init: async () => {
                initOrder.push(pluginId);
              },
            });
          },
        });

      pluginManager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() }
      );
      pluginManager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
      pluginManager.registerService({ ref: coreServices.database, impl: createMockDb() as never }
      );

      await pluginManager.loadPlugins(
        mockRouter,
        [makePlugin("plugin-a"), makePlugin("plugin-b"), makePlugin("plugin-c")],
        { skipDiscovery: true },
      );

      expect(initOrder).toEqual(["plugin-a", "plugin-b", "plugin-c"]);
    });

    it("awaits onPluginsInitialized after the last init, before any afterPluginsReady", async () => {
      // The cache backend serves from here on: plugins write and invalidate in
      // `afterPluginsReady`, and both used to be dropped.
      const order: string[] = [];
      const makePlugin = (pluginId: string) =>
        createBackendPlugin({
          metadata: testPluginMetadata({ pluginId }),
          register(env) {
            env.registerInit({
              deps: {},
              init: async () => void order.push(`init ${pluginId}`),
              afterPluginsReady: async () => void order.push(`ready ${pluginId}`),
            });
          },
        });
      const eventBus = createMockEventBus();
      // The queue backend is down: announcing a plugin fails, the boot does not.
      eventBus.emit = async () => {
        throw new Error("queue is down");
      };
      pluginManager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() });
      pluginManager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
      pluginManager.registerService({ ref: coreServices.database, impl: createMockDb() as never });
      pluginManager.registerService({ ref: hostServices.eventBus, impl: eventBus as never });

      await pluginManager.loadPlugins(
        { route: mock(), all: mock(), newResponse: mock() } as never,
        [makePlugin("plugin-a"), makePlugin("plugin-b")],
        {
          skipDiscovery: true,
          onPluginsInitialized: async () => {
            await Promise.resolve();
            order.push("platform");
          },
        },
      );

      expect(order).toEqual([
        "init plugin-a",
        "init plugin-b",
        "platform",
        "ready plugin-a",
        "ready plugin-b",
      ]);
    });

    it("boots when a plugin awaits the handle of a point nobody offers", async () => {
      interface Things {
        add(item: string): void;
      }
      const received: string[] = [];
      const point = (id: string) => createExtensionPoint<Things>({
          plugin: { pluginId: id.split(".")[0] },
          id: id.split(".")[1],
        });
      const contributor = createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "aa-contributor" }),
        register(env) {
          env.registerInit({
            deps: {},
            init: async () => {
              (await env.getExtensionPoint(point("zz-absent.things"))).add("lost");
              (await env.getExtensionPoint(point("zz-owner.things"))).add("kept");
            },
          });
        },
      });
      const owner = createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "zz-owner" }),
        register(env) {
          env.registerExtensionPoint({
            ref: point("zz-owner.things"),
            create: () => ({ add: (item) => void received.push(item) }),
          });
        },
      });
      pluginManager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() });
      pluginManager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
      pluginManager.registerService({ ref: coreServices.database, impl: createMockDb() as never });
      const booted = pluginManager
        .loadPlugins(
          { route: mock(), all: mock(), newResponse: mock() } as never,
          [contributor, owner],
          { skipDiscovery: true },
        )
        .then(() => "booted");
      expect(await Promise.race([booted, Bun.sleep(5000).then(() => "hangs")])).toBe("booted");
      expect(received).toEqual(["kept"]);
    });

    describe("one init phase", () => {
      const router = {
        route: mock(),
        all: mock(),
        newResponse: mock(),
      } as never;

      const registerCoreMocks = () => {
        pluginManager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() }
        );
        pluginManager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
        pluginManager.registerService({ ref: coreServices.database, impl: createMockDb() as never }
        );
      };

      interface TestPoint {
        add(item: string): void;
      }
      const testPoint = createExtensionPoint<TestPoint>({ plugin: { pluginId: "zz-owner" }, id: "things" });

      it("delivers a contribution made in init whatever the init order", async () => {
        registerCoreMocks();
        const received: Array<{ item: string; plugin: string }> = [];
        const owner = createBackendPlugin({
          metadata: testPluginMetadata({ pluginId: "zz-owner" }),
          register(env) {
            env.registerExtensionPoint({
              ref: testPoint,
              create: ({ plugin }) => ({
              add: (item) => received.push({ item, plugin: plugin.pluginId }),
            }),
            });
            env.registerInit({ deps: {}, init: async () => {} });
          },
        });
        const contributor = createBackendPlugin({
          metadata: testPluginMetadata({ pluginId: "aa-contributor" }),
          register(env) {
            env.registerInit({
              deps: {},
              init: async () => {
                env.getExtensionPoint(testPoint).add("from-init");
              },
            });
          },
        });

        // The contributor sorts and inits first; its call lands on the owner.
        await pluginManager.loadPlugins(router, [contributor, owner], {
          skipDiscovery: true,
        });

        expect(received).toEqual([
          { item: "from-init", plugin: "aa-contributor" },
        ]);
      });

      it("hands the init return value to afterPluginsReady", async () => {
        registerCoreMocks();
        const seen: unknown[] = [];
        const plugin = createBackendPlugin({
          metadata: testPluginMetadata({ pluginId: "init-result" }),
          register(env) {
            env.registerInit({
              deps: {},
              init: async () => ({ answer: 42 }),
              afterPluginsReady: async ({ initResult }) => {
                seen.push(initResult.answer);
              },
            });
          },
        });

        await pluginManager.loadPlugins(router, [plugin], {
          skipDiscovery: true,
        });

        expect(seen).toEqual([42]);
      });

      it("rejects getExtensionPoint during register()", async () => {
        registerCoreMocks();
        const plugin = createBackendPlugin({
          metadata: testPluginMetadata({ pluginId: "early-getter" }),
          register(env) {
            env.getExtensionPoint(testPoint);
          },
        });

        await expect(
          pluginManager.loadPlugins(router, [plugin], { skipDiscovery: true }),
        ).rejects.toThrow(/register\(\) only declares/);
      });
    });
  });

  describe("registerCoreCapabilities", () => {
    it("adds core-router capabilities to the registry", () => {
      pluginManager.registerCoreCapabilities(
        "pluginmanager",
        Object.values(pluginmanagerCapabilities),
      );
      pluginManager.registerCoreCapabilities(
        "api-docs",
        Object.values(apiDocsCapabilities),
      );
      const ids = pluginManager.getAllCapabilities().map((c) => c.id);
      expect(ids).toEqual(
        expect.arrayContaining([
          ...Object.values(pluginmanagerCapabilities).map((c) => c.id),
          ...Object.values(apiDocsCapabilities).map((c) => c.id),
        ]),
      );
    });

    it("refuses capabilities owned by another plugin", () => {
      expect(() =>
        pluginManager.registerCoreCapabilities(
          "pluginmanager",
          Object.values(apiDocsCapabilities),
        ),
      ).toThrow();
    });
  });
});
