import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Usage reporting access rules. One rule gates the consent decision, the
 * preview and the last report. It is global (platform admins, who hold every
 * rule) and never team-scoped: the data is instance-wide and belongs to no
 * resource. Recording UI events and client errors needs no rule: any signed-in
 * user's browser may send them, and they are no-ops unless an admin opted in.
 */
export const usageReportingAccess = {
  settings: defineAccessRule({ plugin: pluginMetadata, resource: "settings", label: "Usage reporting setting", labelPlural: "Usage reporting settings", level: "manage", description: "Choose what usage data this instance reports and preview what would be sent" }),
};


/** The qualified id of the manage rule, as it appears in `user.accessRules`. */
export const USAGE_REPORTING_MANAGE_RULE_ID = `${pluginMetadata.pluginId}.${usageReportingAccess.settings.id}`;
