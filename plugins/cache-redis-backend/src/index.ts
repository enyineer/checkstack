import {
  createBackendPlugin,
  coreServices,
  cacheBackendExtensionPoint,
} from "@checkstack/backend-api";
import { RedisCachePlugin } from "./plugin";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      // The cache manager needs the backends registered: initialize first.
      contributes: [cacheBackendExtensionPoint],
      deps: {
        instanceRuntime: coreServices.instanceRuntime,
        logger: coreServices.logger,
      },
      init: async ({ instanceRuntime, logger }) => {
        logger.debug("🔌 Registering Redis Cache Plugin...");
        // Fold the instance namespace into every cache key so a secondary
        // instance (e.g. the PR-preview instance) sharing the same Redis cannot
        // collide with the default instance's cache - mirroring the BullMQ
        // queue backend's namespacing.
        env.getExtensionPoint(cacheBackendExtensionPoint).register(
          new RedisCachePlugin(instanceRuntime.namespace),
        );
      },
    });
  },
});
