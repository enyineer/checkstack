import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the integration plugin (Settings > Organization).
 */
export const integrationRoutes = createRoutes(
  "integration",
  {
    list: {
      path: "/integrations",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Integrations",
        order: 4,
        keywords: ["connections", "providers", "Jira", "Slack", "webhooks"],
      },
      legacy: ["/integration"],
    },
    connections: {
      path: "/integrations/:providerId",
      ia: { parentRoute: "integration.list", label: "Connections" },
      legacy: ["/integration/connections/:providerId"],
    },
  },
  { mount: "/settings" },
);
