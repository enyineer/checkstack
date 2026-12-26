import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { HttpHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { RequestCollector } from "./request-collector";
import { FlowCollector } from "./flow-collector";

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
        logger.debug("🔌 Registering HTTP Health Check Strategy...");
        const strategy = new HttpHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new RequestCollector());
        collectors.register(new FlowCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
