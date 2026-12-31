import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { ImapHealthCheckStrategy } from "./strategy";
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
        logger.debug("Registering IMAP Health Check Strategy...");
        strategies.register(new ImapHealthCheckStrategy());
        collectors.register(new SessionCollector());
        collectors.register(new MailboxCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
