import { access } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Usage reporting access rules. One rule gates the consent decision, the
 * preview and the last report. It is global (platform admins, who hold every
 * rule) and never team-scoped: the data is instance-wide and belongs to no
 * resource. Recording UI events and client errors needs no rule: any signed-in
 * user's browser may send them, and they are no-ops unless an admin opted in.
 */
export const usageReportingAccess = {
  settings: access(
    "settings",
    "manage",
    "Choose what usage data this instance reports and preview what would be sent",
    { pluginId: pluginMetadata.pluginId },
  ),
};

/** Every usage reporting access rule, for `env.registerAccessRules`. */
export const usageReportingAccessRules = [usageReportingAccess.settings];

/** The qualified id of the manage rule, as it appears in `user.accessRules`. */
export const USAGE_REPORTING_MANAGE_RULE_ID = `${pluginMetadata.pluginId}.${usageReportingAccess.settings.id}`;
