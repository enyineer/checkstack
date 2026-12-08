import { access } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Navigation access rules. Starred, Recent and preferences are personal state
 * with no rule; the only rule gates the instance-wide findability telemetry
 * (opt-in toggle, report and clearing the data). It is not granted by default
 * (admins hold every rule) and is not team-scoped: the data is aggregate,
 * instance-wide and belongs to no resource.
 */
export const navigationAccess = {
  findability: access(
    "findability",
    "manage",
    "Turn findability telemetry on or off and read its report",
    { pluginId: pluginMetadata.pluginId },
  ),
};

/** Every navigation access rule, for `env.registerAccessRules`. */
export const navigationAccessRules = [navigationAccess.findability];
