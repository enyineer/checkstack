import { defineCapabilities } from "@checkstack/common";

import { scriptPackagesAccess, scriptSandboxAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the script-packages plugin. Installing npm packages and
 * loosening the script sandbox are both platform-level, so changing either is
 * admin; the sandbox is its own capability because it confines every script
 * run on the instance.
 */
export const scriptPackagesCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View script packages",
      description:
        "See which npm packages scripts may import, what is installed and which npm registry is used. The access token is never shown.",
      level: "view",
      rules: [scriptPackagesAccess.read],
    },
    manage: {
      title: "Manage script packages",
      description:
        "Choose the allowed npm packages, install them, and change the npm registry and the size limit.",
      level: "admin",
      rules: [scriptPackagesAccess.manage],
      requires: ["view"],
    },
    manageSandbox: {
      title: "Manage script safety",
      description:
        "See and change what every script may do on the servers: network, files, rights and limits.",
      level: "admin",
      rules: [scriptSandboxAccess.manage],
    },
  },
});
