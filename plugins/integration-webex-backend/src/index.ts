import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { providerExtensionPoint } from "@checkstack/integration-backend";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "./plugin-metadata";
import { webexProvider } from "./provider";
import {
  createWebexActions,
  webexMessageArtifactType } from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        // A runAs service account must hold this rule to post Webex messages.
        env
          .getExtensionPoint(providerExtensionPoint)
          .addProvider(webexProvider);
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .registerArtifactType(webexMessageArtifactType);

        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createWebexActions()) {
          actions.registerAction(action);
        }
        logger.debug("✅ Webex automation actions registered");
      },
    });
  },
});
