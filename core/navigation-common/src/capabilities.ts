import { defineCapabilities } from "@checkstack/common";
import { navigationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Navigation capabilities. Starred, Recent and preferences are personal state
 * of the signed-in user and need no capability. The findability telemetry is
 * instance-wide and aggregate, so turning it on or reading its report is an
 * admin decision (it was never default-granted).
 */
export const navigationCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    manageFindability: {
      title: "Manage findability numbers",
      description:
        "Choose whether Checkstack counts how people find pages. Read the report and delete the numbers.",
      level: "admin",
      group: "Platform",
      rules: [navigationAccess.findability],
    },
  },
});
