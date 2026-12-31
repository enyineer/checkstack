import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { GrpcHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { HealthCollector } from "./health-collector";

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
        logger.debug("🔌 Registering gRPC Health Check Strategy...");
        const strategy = new GrpcHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new HealthCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
