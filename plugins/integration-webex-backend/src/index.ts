import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { webexProvider } from "./provider";
import {
  createWebexActions,
  webexMessageArtifactType,
  webexAccess,
} from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // No procedure uses it: a service account needs it to post from an automation.
    env.registerAccessRules([webexAccess.postMessage]);
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(integrationProviderExtensionPoint)
          .register(webexProvider);
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(webexMessageArtifactType);

        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createWebexActions()) {
          actions.register(action);
        }
        logger.debug("✅ Webex automation actions registered");
      },
    });
  },
});
