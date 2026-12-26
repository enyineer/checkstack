import {
  createBackendPlugin,
  coreServices,
  cacheBackendExtensionPoint,
} from "@checkstack/backend-api";
import { InMemoryCachePlugin } from "./plugin";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      // The cache manager needs the backends registered: initialize first.
      contributes: [cacheBackendExtensionPoint],
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        logger.debug("🔌 Registering In-Memory Cache Plugin...");
        env.getExtensionPoint(cacheBackendExtensionPoint).register(
          new InMemoryCachePlugin(),
        );
      },
    });
  },
});
