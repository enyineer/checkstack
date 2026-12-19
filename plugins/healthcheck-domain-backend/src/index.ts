import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { createScopedCache } from "@checkstack/cache-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { DomainHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { ExpiryCollector } from "./expiry-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
      },
      init: async ({ logger, cacheManager }) => {
        const strategies = env.getExtensionPoint(
          healthCheckStrategyExtensionPoint,
        );
        const collectors = env.getExtensionPoint(
          healthCheckCollectorExtensionPoint,
        );
        logger.debug("🔌 Registering Domain expiry Health Check Strategy...");
        // The shared platform cache: with a distributed backend (Redis) one pod's
        // registry answer is reused by every pod, so a fleet makes one RDAP
        // request per domain per window. `getProvider()` is re-read per call
        // (the active backend can be switched at runtime), hence the wrapper.
        const cache = createScopedCache({
          pluginId: pluginMetadata.pluginId,
          provider: {
            get: (args) => cacheManager.getProvider().get(args),
            set: (args) => cacheManager.getProvider().set(args),
            delete: (args) => cacheManager.getProvider().delete(args),
            deleteByPrefix: (args) => cacheManager.getProvider().deleteByPrefix(args),
            has: (args) => cacheManager.getProvider().has(args),
          },
        });
        strategies.register(new DomainHealthCheckStrategy({ logger, cache }));
        collectors.register(new ExpiryCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
