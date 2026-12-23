import { defineAccessRule, defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/** Automations: a team-scopable resource with read, operate and manage levels. */
export const automationResource = defineResource({
  plugin: pluginMetadata,
  id: "automation",
  label: "Automation",
  labelPlural: "Automations",
  levels: {
    read: { description: "View automations and run history" },
    operate: { description: "Run an automation now and cancel a running one" },
    manage: {
      description:
        "Create, edit, enable, disable, delete and test the scripts of automations",
    },
  },
});

/** Rules by level, for `proc({ access: [...] })`. */
export const automationAccess = automationResource.rules;

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const automationResourceTypes = {
  automation: automationResource.type,
};

/**
 * Instance-wide automation settings (how long finished runs and their
 * artifacts are kept). A standalone rule, not team-scoped: the settings belong
 * to no automation. Not granted by default (admins hold every rule).
 */
export const automationSettingsAccess = defineAccessRule({
  plugin: pluginMetadata,
  resource: "settings", label: "Automation setting", labelPlural: "Automation settings",
  level: "manage",
  description: "Change instance-wide automation settings such as run retention",
});
