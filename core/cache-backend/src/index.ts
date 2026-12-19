import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  cacheCapabilities,
  pluginMetadata,
  cacheContract,
  cacheSettingsSection } from "@checkstack/cache-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { createCacheRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(cacheCapabilities));

    env.registerInit({
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        config: coreServices.config,
      },
      init: async ({ logger, rpc, config }) => {
        logger.debug("📦 Initializing Cache Settings Backend...");

        const cacheRouter = createCacheRouter(config);
        rpc.registerRouter({ router: cacheRouter, contract: cacheContract });
        // Settings > Queue and cache > Cache (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { sections: [cacheSettingsSection] },
        });
      },
    });
  },
});
