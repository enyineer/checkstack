import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { ContainerHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import {
  ContainerStatusCollector,
  ContainerStatsCollector,
} from "./collectors";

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
        logger.debug("🔌 Registering Container Health Check Strategy...");
        strategies.register(new ContainerHealthCheckStrategy());
        collectors.register(new ContainerStatusCollector());
        collectors.register(new ContainerStatsCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
