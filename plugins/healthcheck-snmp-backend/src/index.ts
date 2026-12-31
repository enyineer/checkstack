import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { SnmpHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { SnmpCollector } from "./snmp-collector";
import { SnmpMultiCollector, SnmpWalkCollector } from "./snmp-table-collectors";
import { SnmpInterfacesCollector } from "./snmp-interfaces-collector";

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
        collectors.register(new SnmpMultiCollector());
        collectors.register(new SnmpWalkCollector());
        collectors.register(new SnmpInterfacesCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
