import { defineCapabilities } from "@checkstack/common";
import { usageReportingAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of usage reporting. The data is instance-wide and belongs to no
 * resource, so the decision is an `admin` capability (never team-scoped).
 */
export const usageReportingCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    manage: {
      title: "Manage usage reporting",
      description:
        "Choose what anonymous usage data this instance reports and preview what would be sent.",
      level: "admin",
      rules: [usageReportingAccess.settings],
    },
  },
});
