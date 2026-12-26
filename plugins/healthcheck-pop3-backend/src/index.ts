import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { Pop3HealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { SessionCollector } from "./session-collector";
import { MailboxCollector } from "./mailbox-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("Registering POP3 Health Check Strategy...");
        strategies.register(new Pop3HealthCheckStrategy());
        collectors.register(new SessionCollector());
        collectors.register(new MailboxCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
