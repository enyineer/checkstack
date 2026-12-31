import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { DnsHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { LookupCollector } from "./lookup-collector";
import { ConsistencyCollector } from "./consistency-collector";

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
        logger.debug("🔌 Registering DNS Health Check Strategy...");
        const strategy = new DnsHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new LookupCollector());
        collectors.register(new ConsistencyCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
