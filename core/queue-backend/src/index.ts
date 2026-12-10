import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  queueCapabilities,
  pluginMetadata,
  queueContract,
  queueAndCacheSettingsPage } from "@checkstack/queue-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { createQueueRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(queueCapabilities));

    env.registerInit({
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        config: coreServices.config,
        settings: coreServices.settings,
      },
      init: async ({ logger, rpc, config, settings }) => {
        logger.debug("📋 Initializing Queue Settings Backend...");

        // 4. Register oRPC router
        const queueRouter = createQueueRouter({ configService: config, settings });
        rpc.registerRouter(queueRouter, queueContract);
        // Settings > Platform > Queue and cache (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
          settings: { pages: [queueAndCacheSettingsPage] },
        });
      },
    });
  },
});
