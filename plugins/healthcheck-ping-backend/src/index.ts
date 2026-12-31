import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { PingHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { PingCollector } from "./ping-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(
          healthCheckStrategyExtensionPoint,
        );
        const collectors = env.getExtensionPoint(
          healthCheckCollectorExtensionPoint,
        );
        logger.debug("🔌 Registering Ping Health Check Strategy...");
        const strategy = new PingHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new PingCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
