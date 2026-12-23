import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Updates access rules. One rule gates the update-check settings and the
 * outbound proxy settings. It is global (platform admins, who hold every
 * rule) and never team-scoped: the settings are instance-wide and belong to
 * no resource.
 */
export const updatesAccess = {
  settings: defineAccessRule({
    plugin: pluginMetadata,
    resource: "settings", label: "Update setting", labelPlural: "Update settings",
    level: "manage",
    description:
      "Check for Checkstack updates and configure the outbound proxy for update checks and usage reports",
  }),
};

/** The qualified id of the manage rule, as it appears in `user.accessRules`. */
export const UPDATES_MANAGE_RULE_ID = `${pluginMetadata.pluginId}.${updatesAccess.settings.id}`;
