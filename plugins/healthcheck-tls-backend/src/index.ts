import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { TlsHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { CertificateCollector } from "./certificate-collector";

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
        logger.debug("🔌 Registering TLS/SSL Health Check Strategy...");
        const strategy = new TlsHealthCheckStrategy();
        strategies.register(strategy);
        collectors.register(new CertificateCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
