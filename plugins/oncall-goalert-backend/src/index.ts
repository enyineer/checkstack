import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";
import { scheduleProviderExtensionPoint } from "@checkstack/oncall-backend-api";
import { createGoAlertIntegrationProvider } from "./integration-provider";
import { pluginMetadata } from "./plugin-metadata";
import { createGoAlertScheduleProvider } from "./schedule-provider";

export { pluginMetadata } from "./plugin-metadata";
export { GOALERT_READ_QUERY } from "./connection-config";

/**
 * GoAlert for on-call: a connection kind in the integration platform (URL and
 * credentials) and the schedule provider that reads shifts through it.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(integrationProviderExtensionPoint)
          .register(createGoAlertIntegrationProvider());
        env
          .getExtensionPoint(scheduleProviderExtensionPoint)
          .register(createGoAlertScheduleProvider());
        logger.debug("GoAlert schedule provider registered");
      },
    });
  },
});
