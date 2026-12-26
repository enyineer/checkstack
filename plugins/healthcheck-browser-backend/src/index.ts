import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { BrowserFlowCollector } from "./flow-collector";
import { pluginMetadata } from "./plugin-metadata";
import { BrowserHealthCheckStrategy } from "./strategy";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        const strategy = new BrowserHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new BrowserFlowCollector());
        const readiness = strategy.readiness();
        if (readiness.ready) {
          logger.debug("Browser checks are available on this node");
        } else {
          // Said once at start-up; every browser run on this node repeats it.
          logger.warn(`${readiness.reason} ${strategy.readinessDetail() ?? ""}`.trim());
        }
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
