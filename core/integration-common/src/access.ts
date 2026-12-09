import { accessPair } from "@checkstack/common";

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
export const integrationAccess = accessPair(
  "integration",
  {
    read: {
      description:
        "View integration providers and connections (secrets are never shown)",
    },
    operate: {
      description: "Test a saved integration connection",
    },
    manage: {
      description: "Create, change and delete integration connections",
    },
  },
  { pluginId: pluginMetadata.pluginId },
);

/**
 * All access rules for registration with the plugin system.
 */
export const integrationAccessRules = [
  integrationAccess.read,
  integrationAccess.operate,
  integrationAccess.manage,
];
