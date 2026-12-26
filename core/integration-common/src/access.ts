import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Integration plugin.
 *
 * - `read`: see the providers and the saved connections with their REDACTED
 *   config (secret fields removed), and resolve dynamic field options. This is
 *   also what an automation author needs to pick a connection.
 * - `operate`: test a saved connection against the live provider.
 * - `manage`: create, change and delete connections, which carry credentials.
 */
export const integrationAccess = {
  read: defineAccessRule({
    plugin: pluginMetadata,
    resource: "integration", label: "Integration connection", labelPlural: "Integration connections",
    level: "read",
    description:
      "View integration providers and connections (secrets are never shown)",
  }),
  operate: defineAccessRule({
    plugin: pluginMetadata,
    resource: "integration", label: "Integration connection", labelPlural: "Integration connections",
    level: "operate",
    description: "Test a saved integration connection",
  }),
  manage: defineAccessRule({
    plugin: pluginMetadata,
    resource: "integration", label: "Integration connection", labelPlural: "Integration connections",
    level: "manage",
    description: "Create, change and delete integration connections",
  }),
};
