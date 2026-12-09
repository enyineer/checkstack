import { accessPair, resourceType } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the automation plugin's resources.
 * Reference these (never a raw `"automation.automation"` string) at capability
 * call sites so a typo fails typecheck.
 */
export const automationResourceTypes = {
  automation: resourceType(pluginMetadata, "automation"),
};

/**
 * Access rules for the Automation plugin.
 */
export const automationAccess = {
  ...accessPair(
    "automation",
    {
      read: {
        description: "View automations and run history",
      },
      operate: {
        description: "Run an automation now and cancel a running one",
      },
      manage: {
        description:
          "Create, edit, enable, disable, delete and test the scripts of automations",
      },
    },
    { pluginId: pluginMetadata.pluginId, label: "Automation" },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const automationAccessRules = [
  automationAccess.read,
  automationAccess.operate,
  automationAccess.manage,
];
