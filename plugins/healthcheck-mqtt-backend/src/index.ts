import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { MqttHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { SessionCollector } from "./session-collector";
import { RoundTripCollector } from "./roundtrip-collector";
import { RetainedCollector } from "./retained-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("Registering MQTT Health Check Strategy...");
        strategies.register(new MqttHealthCheckStrategy());
        collectors.register(new SessionCollector());
        collectors.register(new RoundTripCollector());
        collectors.register(new RetainedCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
