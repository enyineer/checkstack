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
        "See which npm packages scripts may import, what is installed and the registry and storage settings (never a registry token).",
      level: "view",
      rules: [scriptPackagesAccess.read],
    },
    manage: {
      title: "Manage script packages",
      description:
        "Add and remove allowed npm packages, install them, and change the registry, storage and size limits.",
      level: "admin",
      rules: [scriptPackagesAccess.manage],
      requires: ["view"],
    },
    manageSandbox: {
      title: "Manage the script sandbox",
      description:
        "See and change the cluster-wide limits, filesystem and network rules every script runs under.",
      level: "admin",
      rules: [scriptSandboxAccess.manage],
    },
  },
});
