import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { RconHealthCheckStrategy } from "./strategy";
import { CommandCollector } from "./command-collector";
import { pluginMetadata } from "./plugin-metadata";
import {
  MinecraftPlayersCollector,
  MinecraftServerCollector,
  SourceStatusCollector,
  SourcePlayersCollector,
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
        logger.debug("🔌 Registering RCON Health Check Strategy...");

        // Register the transport strategy
        const strategy = new RconHealthCheckStrategy();
        strategies.register(strategy);

        // Register the generic command collector
        collectors.register(new CommandCollector());

        // Register game-specific collectors
        collectors.register(new MinecraftPlayersCollector());
        collectors.register(new MinecraftServerCollector());
        collectors.register(new SourceStatusCollector());
        collectors.register(new SourcePlayersCollector());

        logger.info(
          "✅ RCON health check registered (strategy + 5 collectors)",
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
