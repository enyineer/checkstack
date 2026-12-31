import { defineCapabilities } from "@checkstack/common";

import { integrationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Integration plugin. Connections hold credentials for
 * external systems (Jira, Teams, webhooks), so creating them is admin.
 */
export const integrationCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View integrations",
      description:
        "See the integration providers and their connections, without any credentials.",
      level: "view",
      rules: [integrationAccess.read],
    },
    test: {
      title: "Test integration connections",
      description:
        "Check that a saved connection still reaches its provider and its credentials work.",
      level: "operate",
      rules: [integrationAccess.operate],
      requires: ["view"],
    },
    manage: {
      title: "Manage integrations",
      description:
        "Create, change and delete connections to external systems, including their credentials.",
      level: "admin",
      rules: [integrationAccess.manage],
      requires: ["test"],
    },
  },
});
