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
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { createCommandRegistry } from "./registry";
import { registerHostSettingsPages } from "./host-settings";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Plugins contribute commands and search providers from their own `init`;
    // the handle knows the contributing plugin, so ids are qualified for it.
    const registry = createCommandRegistry();
    env.registerExtensionPoint({
      ref: searchProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (contribution) =>
          registry.register({ plugin, contribution }),
      }),
    });

    env.registerInit({
      clients: { auth: AuthApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
      },
      init: async ({ clients: { auth: authClient }, rpc, logger }) => {
        logger.debug("Initializing Command Backend...");

        // Register oRPC router
        const commandRouter = createCommandRouter({
          logger,
          registry,
          isTeamManager: async ({ userId }) => {
            const { isTeamManager } = await authClient.isTeamManager({ userId });
            return isTeamManager;
          },
        });
        rpc.registerRouter({ router: commandRouter, contract: commandContract });
        registerHostSettingsPages();

        logger.debug("✅ Command Backend initialized.");
      },
      afterPluginsReady: async ({ logger, onHook }) => {
        // Subscribe to plugin deregistration to clean up their commands
        onHook({
          hook: coreHooks.pluginDeregistering,
          listener: async ({ metadataPluginId }) => {
            // Providers are keyed by the plugin id they registered under; a
            // package without a backend part registered none.
            if (!metadataPluginId) return;
            const removed = registry.unregisterByPluginId({ pluginId: metadataPluginId });
            if (removed > 0) {
              logger.debug(
                `[command-backend] Unregistered ${removed} search provider(s) for plugin: ${metadataPluginId}`,
              );
            }
          },
          options: { mode: "instance-local" },
        });
      },
    });
  },
});
