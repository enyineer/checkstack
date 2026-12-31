import { flattenAccessRules } from "@checkstack/common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { teamsProvider } from "./provider";
import {
  createTeamsActions,
  teamsAccess,
  teamsMessageArtifactType } from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // A runAs service account must hold this rule to post Teams messages. No
    // procedure uses it, so it is registered here: a role can only grant a
    // permission that is.
    env.registerAccessRules(flattenAccessRules(teamsAccess));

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
