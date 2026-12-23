import { ServiceRegistry } from "../services/service-registry";
import { createExtensionPointManager } from "./extension-points";
import { PluginHttpHandlers } from "./plugin-http-handlers";
import type { PluginLoaderDeps } from "./plugin-loader";

/** Empty host registries for a loader test; override what the test looks at. */
export function createTestHostState(
  overrides: Partial<PluginLoaderDeps> = {},
): PluginLoaderDeps {
  const registry = overrides.registry ?? new ServiceRegistry();
  const pluginMetadataRegistry: PluginLoaderDeps["pluginMetadataRegistry"] =
    overrides.pluginMetadataRegistry ?? new Map();
  return {
    registry,
    pluginRpcRouters: new Map(),
    pluginHttpHandlers: new PluginHttpHandlers(),
    extensionPointManager: createExtensionPointManager(),
    registeredAccessRules: [],
    registeredCapabilities: [],
    registeredResourceTypes: new Set(),
    db: {} as PluginLoaderDeps["db"],
    pluginMetadataRegistry,
    cleanupHandlers: new Map(),
    shutdownHooks: new Map(),
    pluginContractRegistry: new Map(),
    registerReadinessCheck: () => {},
    // What the plugin manager's teardown does for the loader's decisions.
    unloadPlugin: async ({ pluginId }) => {
      registry.unregisterByOwner({ owner: pluginId });
      pluginMetadataRegistry.delete(pluginId);
    },
    ...overrides,
  };
}
