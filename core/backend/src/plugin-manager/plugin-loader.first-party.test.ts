import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import {
  createBackendPlugin,
  createExtensionPoint,
  type BackendPluginRegistry,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import type { AnyContractRouter } from "@orpc/contract";
import { ServiceRegistry } from "../services/service-registry";
import { createExtensionPointManager } from "./extension-points";
import { registerPlugin, type PluginLoaderDeps } from "./plugin-loader";
import type { PendingInit } from "./types";

/**
 * The host, not the plugin, says whether a plugin is first-party: registries
 * that reserve a namespace for first-party plugins (GitOps kinds) read
 * `PluginMetadata.firstParty` from what the extension point manager receives.
 */
interface Probe {
  contribute(): void;
}
const probePoint = createExtensionPoint<Probe>({ id: "test.firstPartyProbe" });

async function metadataSeenByExtensionPoint({
  pluginName,
  claimed,
}: {
  pluginName: string | undefined;
  claimed?: boolean;
}): Promise<PluginMetadata | undefined> {
  const manager = createExtensionPointManager();
  let seen: PluginMetadata | undefined;
  const real = manager.getExtensionPoint.bind(manager);
  manager.getExtensionPoint = ((args: { plugin: PluginMetadata }) => {
    seen = args.plugin;
    return real(args as never);
  }) as typeof manager.getExtensionPoint;

  let env: BackendPluginRegistry | undefined;
  const contributor = createBackendPlugin({
    metadata: testPluginMetadata({
      pluginId: "contributor",
      // A plugin cannot vouch for itself.
      ...(claimed === undefined ? {} : { firstParty: claimed }),
    }),
    register: (captured) => {
      env = captured;
    },
  });
  const deps: PluginLoaderDeps = {
    registry: new ServiceRegistry(),
    pluginRpcRouters: new Map(),
    pluginHttpHandlers: new Map(),
    extensionPointManager: manager,
    registeredAccessRules: [],
    getAllAccessRules: () => [],
    registerContractAccessRules: () => {},
    registerReadinessCheck: () => {},
    registeredCapabilities: [],
    shutdownHooks: new Map(),
    getAllCapabilities: () => [],
    getResourceKinds: () => [],
    getAnonymousUsableAccessRuleIds: () => [],
    db: {} as PluginLoaderDeps["db"],
    pluginMetadataRegistry: new Map(),
    cleanupHandlers: new Map(),
    pluginContractRegistry: new Map<string, AnyContractRouter>(),
  };
  const pendingInits: PendingInit[] = [];
  await registerPlugin({
    backendPlugin: contributor,
    pluginPath: "/virtual/contributor",
    ...(pluginName === undefined ? {} : { pluginName }),
    pendingInits,
    providedBy: new Map(),
    deps,
  });
  if (!env) throw new Error("env was not captured");
  env.getExtensionPoint(probePoint);
  return seen;
}

describe("registerPlugin first-party marking", () => {
  it("marks a @checkstack package first-party", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@checkstack/healthcheck-backend",
    });
    expect(seen?.firstParty).toBe(true);
  });

  it("marks any other package third-party", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@acme/pagerduty-backend",
    });
    expect(seen?.firstParty).toBe(false);
  });

  it("marks a plugin with no package name third-party", async () => {
    const seen = await metadataSeenByExtensionPoint({ pluginName: undefined });
    expect(seen?.firstParty).toBe(false);
  });

  it("overrides what a plugin claims in its own metadata", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@acme/pagerduty-backend",
      claimed: true,
    });
    expect(seen?.firstParty).toBe(false);
  });
});
