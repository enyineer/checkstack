import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { WebSocketHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { ConnectionCollector } from "./connection-collector";
import { MessageCollector } from "./message-collector";
import { CloseCollector } from "./close-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("Registering WebSocket Health Check Strategy...");
        strategies.register(new WebSocketHealthCheckStrategy());
        collectors.register(new ConnectionCollector());
        collectors.register(new MessageCollector());
        collectors.register(new CloseCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
