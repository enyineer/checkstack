import type { CleanupHandler } from "@checkstack/backend-api";
import { describe, expect, it } from "bun:test";
import { createBackendPlugin } from "@checkstack/backend-api";
import {
  defineCapabilities,
  type AccessRule,
  type CapabilityDefinition,
  type PluginMetadata, testPluginMetadata } from "@checkstack/common";
import type { AnyContractRouter } from "@orpc/contract";
import { ServiceRegistry } from "../services/service-registry";
import { createExtensionPointManager } from "./extension-points";
import { registerPlugin, type PluginLoaderDeps } from "./plugin-loader";
import { assertCapabilitiesOwnedBy } from "./capability-registration";
import type { PendingInit } from "./types";

const own = defineCapabilities(
  testPluginMetadata({ pluginId: "mine" }),
  { view: { title: "View", description: "See.", level: "view", rules: [] } },
);
const other = defineCapabilities(
  testPluginMetadata({ pluginId: "theirs" }),
  { view: { title: "View", description: "See.", level: "view", rules: [] } },
);

describe("assertCapabilitiesOwnedBy", () => {
  it("accepts capabilities owned by the registering plugin", async () => {
    expect(() =>
      assertCapabilitiesOwnedBy({
        pluginId: "mine",
        capabilities: Object.values(own),
      }),
    ).not.toThrow();
  });

  it("rejects capabilities from another plugin namespace", async () => {
    expect(() =>
      assertCapabilitiesOwnedBy({
        pluginId: "mine",
        capabilities: [...Object.values(own), ...Object.values(other)],
      }),
    ).toThrow(/theirs\.view/);
  });
});

describe("env.registerCapabilities (plugin loader)", () => {
  async function load({
    pluginId,
    capabilities,
  }: {
    pluginId: string;
    capabilities: CapabilityDefinition[];
  }) {
    const registeredCapabilities: CapabilityDefinition[] = [];
    const deps: PluginLoaderDeps = {
      registry: new ServiceRegistry(),
      pluginRpcRouters: new Map<string, unknown>(),
      pluginHttpHandlers: new Map<
        string,
        (req: Request) => Promise<Response>
      >(),
      extensionPointManager: createExtensionPointManager(),
      registeredAccessRules: [] as (AccessRule & { pluginId: string })[],
      getAllAccessRules: () => [],
      registerContractAccessRules: () => {},
      registerReadinessCheck: () => {},
      registeredCapabilities,
      shutdownHooks: new Map(),
      getAllCapabilities: () => [...registeredCapabilities],
      getResourceKinds: () => [],
      getAnonymousUsableAccessRuleIds: () => [],
      db: {} as PluginLoaderDeps["db"],
      pluginMetadataRegistry: new Map<string, PluginMetadata>(),
      cleanupHandlers: new Map<string, CleanupHandler[]>(),
      pluginContractRegistry: new Map<string, AnyContractRouter>(),
    };
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId }),
      register: (env) => {
        env.registerCapabilities(capabilities);
      },
    });
    const pendingInits: PendingInit[] = [];
    await registerPlugin({
      backendPlugin: plugin,
      pluginPath: "",
      pendingInits,
      providedBy: new Map<string, string>(),
      deps,
    });
    return deps;
  }

  it("collects every plugin's capabilities into one registry", async () => {
    const deps = await load({
      pluginId: "mine",
      capabilities: Object.values(own),
    });
    expect(deps.getAllCapabilities().map((c) => c.id)).toEqual([
      "mine.view",
    ]);
  });

  it("refuses capabilities owned by a different plugin", async () => {
    await expect(
      load({ pluginId: "mine", capabilities: Object.values(other) }),
    ).rejects.toThrow(/another plugin/);
  });
});
