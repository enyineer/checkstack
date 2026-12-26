import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { TcpHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { BannerCollector } from "./banner-collector";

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
        logger.debug("🔌 Registering TCP Health Check Strategy...");
        const strategy = new TcpHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new BannerCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
