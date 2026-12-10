import { flattenAccessRules } from "@checkstack/common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  cacheCapabilities,
  pluginMetadata,
  cacheContract,
  cacheSettingsSection,
  cacheAccess,
} from "@checkstack/cache-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { createCacheRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules(flattenAccessRules(cacheAccess));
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
        rpc.registerRouter(cacheRouter, cacheContract);
        // Settings > Queue and cache > Cache (palette, findSettings).
        registerSearchProvider({
          pluginMetadata,
          settings: { sections: [cacheSettingsSection] },
        });
      },
    });
  },
});
