import { defineCapabilities } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { oncallAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * On-call capabilities.
 *
 * - `view`: see schedules, policies and who is on call. Not public-safe: a
 *   roster of people with phone numbers behind it is internal.
 * - `respond` (operate): page on-call, acknowledge and resolve pages.
 * - `manage` (edit): build schedules and policies and attach them.
 */
export const oncallCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View on-call",
      description:
        "See who is on call, the schedules and the escalation policies.",
      level: "view",
      rules: [
        oncallAccess.schedule.read,
        oncallAccess.policy.read,
        oncallAccess.page.read,
      ],
      requires: [catalogCapabilities.viewSystems.ref],
    },
    respond: {
      title: "Respond to on-call alerts",
      description:
        "Alert the people on call for a system, and acknowledge or resolve on-call alerts.",
      level: "operate",
      rules: [oncallAccess.page.operate],
      requires: ["view"],
    },
    manage: {
      title: "Manage on-call",
      description:
        "Create and change schedules, rotations, overrides and escalation policies, and attach them to systems, groups and teams.",
      level: "edit",
      rules: [oncallAccess.schedule.manage, oncallAccess.policy.manage],
      requires: ["respond"],
    },
  },
});
