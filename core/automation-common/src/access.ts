import { defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/** Automations: a team-scopable resource with read, operate and manage levels. */
export const automationResource = defineResource(pluginMetadata, "automation", {
  label: "Automation",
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
