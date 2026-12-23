import { defineCapabilities } from "@checkstack/common";
import { updatesAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the updates plugin. The settings are instance-wide and
 * belong to no resource, so the decision is an `admin` capability (never
 * team-scoped).
 */
export const updatesCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    manage: {
      title: "Manage updates",
      description:
        "Check for Checkstack updates and configure the outbound proxy for update checks and usage reports.",
      level: "admin",
      rules: [updatesAccess.settings],
    },
  },
});
