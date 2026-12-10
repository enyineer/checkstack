import {
  createBackendPlugin,
  coreServices,
  coreHooks,
} from "@checkstack/backend-api";
import {
  pluginMetadata,
  commandContract,
} from "@checkstack/command-common";
import { AuthApi } from "@checkstack/auth-common";
import { createCommandRouter } from "./router";
import {
  registerSearchProviderFor,
  searchProviderExtensionPoint,
  unregisterProvidersByPluginId,
} from "./registry";
import { registerHostSettingsPages } from "./host-settings";

// Re-export registry functions for other plugins to use
export {
  searchProviderExtensionPoint,
  unregisterSearchProvider,
  clearRegistry,
  type SearchProviderExtensionPoint,
  type BackendSearchProvider,
  type SearchContext,
  type CommandDefinition,
  type RegisterSearchProviderOptions,
} from "./registry";
export {
  getResolvedSettingsPages,
  findVisibleSettings,
  settingsSearchResults,
  collectGateResourceTypes,
} from "./settings-registry";
export {
  createFilterAccessibleIds,
  type FilterAccessibleIds,
} from "./search-access";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Plugins contribute commands and search providers from their own `init`;
    // the handle knows the contributing plugin, so ids are qualified for it.
    env.registerExtensionPoint(searchProviderExtensionPoint, ({ plugin }) => ({
      registerSearchProvider: (contribution) =>
        registerSearchProviderFor({ plugin, contribution }),
    }));

    env.registerInit({
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        rpcClient: coreServices.rpcClient,
      },
      init: async ({ rpc, logger, rpcClient }) => {
        logger.debug("Initializing Command Backend...");

        // Register oRPC router
        const authClient = rpcClient.forPlugin(AuthApi);
        const commandRouter = createCommandRouter({
          logger,
          isTeamManager: async ({ userId }) => {
            const { isTeamManager } = await authClient.isTeamManager({ userId });
            return isTeamManager;
          },
        });
        rpc.registerRouter(commandRouter, commandContract);
        registerHostSettingsPages();

        logger.debug("✅ Command Backend initialized.");
      },
      afterPluginsReady: async ({ logger, onHook }) => {
        // Subscribe to plugin deregistration to clean up their commands
        onHook(
          coreHooks.pluginDeregistering,
          async ({ pluginId }) => {
            const removed = unregisterProvidersByPluginId(pluginId);
            if (removed > 0) {
              logger.debug(
                `[command-backend] Unregistered ${removed} search provider(s) for plugin: ${pluginId}`
              );
            }
          },
          { mode: "instance-local" }
        );
      },
    });
  },
});
