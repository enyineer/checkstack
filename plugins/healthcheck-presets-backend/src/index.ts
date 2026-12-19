import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { healthCheckTemplateExtensionPoint } from "@checkstack/healthcheck-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { HTTP_STRATEGY_ID, presetTemplates } from "./templates";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        logger.debug("🔌 Registering health check presets (Elasticsearch, RabbitMQ)...");
        env
          .getExtensionPoint(healthCheckTemplateExtensionPoint)
          .registerTemplates({
            strategyId: HTTP_STRATEGY_ID,
            templates: presetTemplates,
          });
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
