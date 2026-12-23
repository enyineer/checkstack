import { defineCapabilities } from "@checkstack/common";
import { integrationCapabilities } from "@checkstack/integration-common";

import { automationAccess, automationSettingsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Automation plugin. Automations react to events about
 * systems (the run context carries a `systemId`), which wave 4 uses to let a
 * team that owns a system see and run the automations about it.
 */
export const automationCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View automations",
      description: "See automations, their definitions and their run history.",
      level: "view",
      rules: [automationAccess.read],
      scopedBy: { type: "catalog.system", via: "systemId" },
    },
    run: {
      title: "Run automations",
      description:
        "Run an automation now and cancel a run that is in progress, without changing the automation.",
      level: "operate",
      rules: [automationAccess.operate],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemId" },
    },
    edit: {
      title: "Build automations",
      description:
        "Create, change, test, enable, disable and delete automations, including the scripts they run.",
      level: "edit",
      rules: [automationAccess.manage],
      requires: ["run", integrationCapabilities.view.ref],
    },
    manageSettings: {
      title: "Manage automation settings",
      description:
        "Change instance-wide automation settings, such as how long finished runs and their artifacts are kept.",
      level: "admin",
      rules: [automationSettingsAccess],
    },
  },
});
