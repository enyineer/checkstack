import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { KubernetesHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { WorkloadCollector } from "./workload-collector";
import { PodsCollector } from "./pods-collector";
import { CronJobCollector } from "./cronjob-collector";
import { NodesCollector } from "./nodes-collector";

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
        logger.debug("🔌 Registering Kubernetes Health Check Strategy...");
        strategies.register(new KubernetesHealthCheckStrategy());
        collectors.register(new WorkloadCollector());
        collectors.register(new PodsCollector());
        collectors.register(new CronJobCollector());
        collectors.register(new NodesCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
