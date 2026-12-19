import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { SshHealthCheckStrategy } from "./strategy";
import { CommandCollector } from "./command-collector";
import { pluginMetadata } from "./plugin-metadata";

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
        logger.debug("🔌 Registering SSH Health Check Strategy...");
        const strategy = new SshHealthCheckStrategy();
        strategies.register(strategy);

        // Register the built-in command collector (allows "basic mode" via collector UI)
        collectors.register(new CommandCollector());
        logger.debug("   -> Registered __command__ collector");
      },
    });
  },
});
