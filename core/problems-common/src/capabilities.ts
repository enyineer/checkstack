import { defineCapabilities } from "@checkstack/common";
import { problemsSettingsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the problems platform. Reading problems needs no capability
 * of its own: each kind's read gate decides (see `defineProblemKind`).
 */
export const problemsCapabilities = defineCapabilities(pluginMetadata, {
  manageSettings: {
    title: "Manage problem settings",
    description: "Change instance-wide problem settings, such as how long closed problems are kept.",
    level: "admin",
    rules: [problemsSettingsAccess],
  },
});
