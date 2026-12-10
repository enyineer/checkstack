import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { providerExtensionPoint } from "@checkstack/integration-backend";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "./plugin-metadata";
import { teamsProvider } from "./provider";
import {
  createTeamsActions,
  teamsMessageArtifactType } from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        // A runAs service account must hold this rule to post Teams messages.
        env
          .getExtensionPoint(providerExtensionPoint)
          .addProvider(teamsProvider);
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .registerArtifactType(teamsMessageArtifactType);

        const actions = env.getExtensionPoint(automationActionExtensionPoint);
        for (const action of createTeamsActions()) {
          actions.registerAction(action);
        }
        logger.debug("✅ Teams automation actions registered");
      },
    });
  },
});
