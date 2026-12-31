import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Schedules: a team-scopable resource. A schedule's layers and overrides are
 * part of it (one grant covers all of them). Read shows who is on call;
 * manage edits the rotation, adds overrides and attaches the schedule.
 */
export const scheduleResource = defineResource({
  plugin: pluginMetadata,
  id: "schedule",
  label: "Schedule",
  labelPlural: "Schedules",
  levels: {
    read: { description: "See on-call schedules and who is on call" },
    manage: {
      description:
        "Create and edit on-call schedules, rotations and overrides, and attach schedules to teams",
    },
  },
});

/** Escalation policies: who is reached, in which order, when nobody answers. */
export const policyResource = defineResource({
  plugin: pluginMetadata,
  id: "policy",
  label: "Escalation policy",
  labelPlural: "Escalation policies",
  levels: {
    read: { description: "See escalation policies" },
    manage: { description: "Create, edit and delete escalation policies" },
  },
});

/**
 * Pages are not a team-scoped resource of their own: who may see or answer a
 * page is decided per SYSTEM (read access to the page's system), like Home
 * triage acknowledgements. `read` is held globally (View on-call); `operate`
 * is the Responder level and is also satisfied by a team Responder role on
 * the system (the `parent` instance mode).
 */
export const pageAccess = {
  read: defineAccessRule({
    plugin: pluginMetadata,
    resource: "page", label: "On-call alert", labelPlural: "On-call alerts",
    level: "read",
    description: "See on-call alerts and their timeline",
  }),
  operate: defineAccessRule({
    plugin: pluginMetadata,
    resource: "page", label: "On-call alert", labelPlural: "On-call alerts",
    level: "operate",
    description: "Alert the people on call, and acknowledge or resolve on-call alerts",
  }),
};

/** Rules by name, for `proc({ access: [...] })`. */
export const oncallAccess = {
  schedule: scheduleResource.rules,
  policy: policyResource.rules,
  page: pageAccess,
};

/**
 * Resource types by name, for capability call sites. Derived from the
 * resources above, so the frontend gate and the backend grant key agree by
 * construction (see `.claude/rules/rlac.md`).
 */
export const oncallResourceTypes = {
  schedule: scheduleResource.type,
  policy: policyResource.type,
};
