import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { JenkinsHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import {
  ServerInfoCollector,
  JobStatusCollector,
  BuildHistoryCollector,
  QueueInfoCollector,
  NodeHealthCollector,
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
        logger.debug("🔌 Registering Jenkins Health Check Strategy...");

        // Register the transport strategy
        const strategy = new JenkinsHealthCheckStrategy();
        strategies.register(strategy);

        // Register all collectors
        collectors.register(new ServerInfoCollector());
        collectors.register(new JobStatusCollector());
        collectors.register(new BuildHistoryCollector());
        collectors.register(new QueueInfoCollector());
        collectors.register(new NodeHealthCollector());

        logger.info(
          "✅ Jenkins health check registered (strategy + 5 collectors)",
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
