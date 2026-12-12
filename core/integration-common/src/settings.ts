import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { integrationAccess } from "./access";

/**
 * Settings > Organization > Integrations (`/settings/integrations`): the
 * available providers and their connections. A provider's connections open on
 * the `:providerId` sub-route.
 */
export const integrationSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "integrations",
  group: "organization",
  label: "Integrations",
  description:
    "Connections to Jira, Slack, webhooks and other systems that automations use.",
  icon: "Webhook",
  routes: { page: "list", legacy: ["/integration"] },
  keywords: ["connections", "providers", "jira", "slack", "webhooks"],
  order: 4,
  sections: [
    {
      id: "providers",
      label: "Providers",
      description: "Integration providers and their configured connections.",
      keywords: ["connection", "test connection", "credentials"],
      gate: { anyRule: [integrationAccess.manage] },
      aiTools: [
        "integration.listProviders",
        "integration.listConnections",
        "integration.createConnection",
        "integration.updateConnection",
        "integration.deleteConnection",
        "integration.testConnection",
      ],
    },
  ],
  subRoutes: [
    {
      path: "/:providerId",
      label: "Connections",
      key: "connections",
      legacy: ["/integration/connections/:providerId"],
    },
  ],
});
