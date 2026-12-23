import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { integrationAccess } from "./access";
import { integrationContract } from "./rpc-contract";

/**
 * Settings > Organization > Integrations (`/settings/integrations`): the
 * available providers and their connections. A provider's connections open on
 * the `/provider/:providerId` sub-route; a connection is created and edited on its own
 * full page below that list (`/provider/:providerId/new`,
 * `/provider/:providerId/:connectionId`).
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
      path: "/provider/:providerId",
      label: "Connections",
      key: "connections",
      legacy: [
        "/integration/connections/:providerId",
        "/settings/integrations/:providerId",
      ],
    },
    {
      path: "/provider/:providerId/new",
      label: "New connection",
      key: "connectionCreate",
      legacy: ["/settings/integrations/:providerId/new"],
      parent: "connections",
      gate: { procedure: integrationContract.createConnection },
    },
    {
      path: "/provider/:providerId/:connectionId",
      label: "Connection",
      key: "connectionEdit",
      legacy: ["/settings/integrations/:providerId/:connectionId"],
      parent: "connections",
      gate: { procedure: integrationContract.updateConnection },
    },
  ],
});
