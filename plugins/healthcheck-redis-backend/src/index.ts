import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { RedisHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { CommandCollector } from "./command-collector";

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
        logger.debug("🔌 Registering Redis Health Check Strategy...");
        const strategy = new RedisHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new CommandCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
