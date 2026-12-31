import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { SmtpHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { SessionCollector } from "./session-collector";
import { AuthCollector } from "./auth-collector";
import { RecipientCollector } from "./recipient-collector";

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
        logger.debug("Registering SMTP Health Check Strategy...");
        strategies.register(new SmtpHealthCheckStrategy());
        collectors.register(new SessionCollector());
        collectors.register(new AuthCollector());
        collectors.register(new RecipientCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
