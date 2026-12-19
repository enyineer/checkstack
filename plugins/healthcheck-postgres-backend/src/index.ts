import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { PostgresHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { QueryCollector } from "./query-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("🔌 Registering PostgreSQL Health Check Strategy...");
        const strategy = new PostgresHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new QueryCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
