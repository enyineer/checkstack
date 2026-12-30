import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { teamsProvider } from "./provider";
import {
  createTeamsActions,
  teamsMessageArtifactType,
  teamsAccess,
} from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // No procedure uses it: a service account needs it to post from an automation.
    env.registerAccessRules([teamsAccess.postMessage]);
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(integrationProviderExtensionPoint)
          .register(teamsProvider);
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(teamsMessageArtifactType);

        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createTeamsActions()) {
          actions.register(action);
        }
        logger.debug("✅ Teams automation actions registered");
      },
    });
  },
});
