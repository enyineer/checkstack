import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { MailRoundTripHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { DeliveryCollector } from "./delivery-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("Registering Mail Round Trip Health Check Strategy...");
        strategies.register(new MailRoundTripHealthCheckStrategy());
        collectors.register(new DeliveryCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
