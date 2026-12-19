import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { SnmpHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { SnmpCollector } from "./snmp-collector";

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
        logger.debug("🔌 Registering SNMP Health Check Strategy...");
        const strategy = new SnmpHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new SnmpCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
