import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Navigation access rules. Starred, Recent and preferences are personal state
 * with no rule; the only rule gates the instance-wide findability telemetry
 * (opt-in toggle, report and clearing the data). It is not granted by default
 * (admins hold every rule) and is not team-scoped: the data is aggregate,
 * instance-wide and belongs to no resource.
 */
export const navigationAccess = {
  findability: defineAccessRule({ plugin: pluginMetadata, resource: "findability", label: "Search and navigation statistics", labelPlural: "Search and navigation statistics", level: "manage", description: "Turn the search and navigation statistics on or off, read them and delete them" }),
};
