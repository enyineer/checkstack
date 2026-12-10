import { flattenAccessRules } from "@checkstack/common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  queueCapabilities,
  pluginMetadata,
  queueContract,
  queueAndCacheSettingsPage,
  queueAccess,
} from "@checkstack/queue-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { createQueueRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules(flattenAccessRules(queueAccess));
    env.registerCapabilities(Object.values(queueCapabilities));

    env.registerInit({
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        config: coreServices.config,
      },
      init: async ({ logger, rpc, config }) => {
        logger.debug("📋 Initializing Queue Settings Backend...");

        // 4. Register oRPC router
        const queueRouter = createQueueRouter(config);
        rpc.registerRouter(queueRouter, queueContract);
        // Settings > Platform > Queue and cache (palette, findSettings).
        registerSearchProvider({
          pluginMetadata,
          settings: { pages: [queueAndCacheSettingsPage] },
        });
      },
    });
  },
});
