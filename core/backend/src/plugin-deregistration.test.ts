import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  coreServices,
  createBackendPlugin,
  createExtensionPoint,
  createOwnedRegistry,
  createServiceRef,
  type BackendPlugin,
} from "@checkstack/backend-api";
import { ResourceResolverRegistry, hostServices } from "@checkstack/backend-api/host";
import {
  createMockDb,
  createMockEventBus,
  createMockLogger,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";
import {
  defineCapabilities,
  defineResource,
  testPluginMetadata,
} from "@checkstack/common";
import { db } from "./db";
import { PluginManager } from "./plugin-manager";

/**
 * Removing a plugin from a running process.
 *
 * Everything a plugin can register is registered here through the real `env`,
 * and afterwards none of it is left. Whatever stays behind would answer for a
 * plugin that is gone, or make the next version of it fail with "already
 * registered". Data is never touched: that is the uninstall's own, later step.
 */

const things = createExtensionPoint<{ register(id: string): void }>({
  plugin: { pluginId: "widget" },
  id: "things",
});
const service = createServiceRef<{ ping(): string }>({ plugin: { pluginId: "widget" }, id: "pinger" });
const ownedRegistry = createOwnedRegistry<{ id: string }>({
  name: "test.deregistration",
  idMode: "prefix",
});
const metadata = testPluginMetadata({ pluginId: "widget" });

interface Internals {
  registry: { has: (ref: { id: string }) => boolean };
  pluginHttpHandlers: Map<string, unknown>;
  cleanupHandlers: Map<string, unknown>;
  shutdownHooks: Map<string, unknown>;
  hookSubscriptions: Map<string, unknown>;
  pluginMetadataRegistry: Map<string, unknown>;
  pluginJobs: Map<string, unknown>;
  registeredResourceTypes: Set<string>;
  unloadPlugin: (args: {
    pluginId: string;
    reason?: "uninstall" | "upgrade";
  }) => Promise<void>;
}

const internals = (manager: PluginManager): Internals =>
  manager as unknown as Internals;

function widget({ onCleanup }: { onCleanup: (reason: string) => void }): BackendPlugin {
  return createBackendPlugin({
    metadata,
    register: (env) => {
      env.registerService({ ref: service, impl: { ping: () => "pong" } });
      env.registerExtensionPoint({ ref: things, create: () => ({ register: () => {} }) });
      env.registerResource({
        resource: defineResource({ plugin: metadata, id: "gadget", ...{
          label: "Gadget",
          labelPlural: "Gadgets",
          levels: {
            read: { description: "See gadgets." },
            manage: { description: "Edit gadgets." },
          },
        } as never }),
      });
      env.registerCapabilities(
        Object.values(
          defineCapabilities({
            plugin: metadata,
            capabilities: {
              look: { title: "Look", description: "Look.", level: "view", rules: [] },
            },
          }),
        ),
      );
      env.registerCleanup({ name: "widget", run: ({ reason }) => onCleanup(reason) });
      env.registerShutdownHook({ name: "widget", run: async () => {} });
      env.registerJob({ id: "tick", label: "Run tick", intervalSeconds: 60, run: async () => {} });
      env.registerInit({
        deps: {},
        init: async () => {
          ownedRegistry.register({ owner: metadata, definition: { id: "one" } });
        },
        afterPluginsReady: async ({ onHook }) => {
          onHook({
            hook: { id: "x" } as never,
            listener: async () => {},
            options: { mode: "broadcast" },
          });
        },
      });
    },
  });
}

describe("removing a plugin from a running process", () => {
  let manager: PluginManager;
  let reasons: string[];

  beforeEach(async () => {
    manager = new PluginManager();
    reasons = [];
    manager.registerService({ ref: coreServices.queueManager, impl: createMockQueueManager() });
    manager.registerService({ ref: coreServices.logger, impl: createMockLogger() });
    manager.registerService({ ref: coreServices.database, impl: createMockDb() as never });
    manager.registerService({
      ref: hostServices.resourceResolverRegistry,
      impl: new ResourceResolverRegistry({}),
    });
    manager.registerService({ ref: hostServices.eventBus, impl: createMockEventBus() as never });
    await manager.loadPlugins(
      { route: mock(), all: mock(), newResponse: mock() } as never,
      [widget({ onCleanup: (reason) => reasons.push(reason) })],
      { skipDiscovery: true },
    );
  });

  afterEach(() => {
    ownedRegistry.unregisterByOwner({ pluginId: "widget" });
  });

  it("leaves nothing the plugin registered", async () => {
    const state = internals(manager);
    expect(state.registry.has(service)).toBe(true);
    expect(manager.getAllAccessRules().length).toBeGreaterThan(0);
    expect(manager.getAllCapabilities().length).toBeGreaterThan(0);
    expect(state.registeredResourceTypes.has("widget.gadget")).toBe(true);
    expect(ownedRegistry.has("widget.one")).toBe(true);

    await state.unloadPlugin({ pluginId: "widget", reason: "uninstall" });

    expect(state.registry.has(service)).toBe(false);
    expect(manager.getAllAccessRules()).toEqual([]);
    expect(manager.getAllCapabilities()).toEqual([]);
    expect(state.registeredResourceTypes.size).toBe(0);
    expect(ownedRegistry.has("widget.one")).toBe(false);
    expect(
      manager.listExtensionPoints().find((point) => point.id === things.id)?.owner,
    ).toBeUndefined();
    for (const map of [
      state.cleanupHandlers,
      state.shutdownHooks,
      state.hookSubscriptions,
      state.pluginMetadataRegistry,
      state.pluginJobs,
    ]) {
      expect(map.has("widget")).toBe(false);
    }
    expect(reasons).toEqual(["uninstall"]);
  });

  it("deletes no data", async () => {
    await internals(manager).unloadPlugin({ pluginId: "widget", reason: "uninstall" });
    expect(db.execute).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });
});
